/** 语音转文字。用浏览器自带的识别功能，不花钱、不经过本项目的后端。 */

interface SpeechResultEvent { results: ArrayLike<ArrayLike<{ transcript: string }>> }
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type RecognitionClass = new () => Recognition;

export interface Handlers {
  /** 边说边更新，每次都是到目前为止的完整文字 */
  onText: (text: string) => void;
  /** 结束时只调用一次；出错时带说明。主动取消不会调用 */
  onEnd: (problem?: string) => void;
}
export interface Session { stop: () => void; cancel: () => void }

const KEYBOARD_TIP = "可以改用输入法键盘上的话筒，Windows 电脑按 Win+H";
export const USE_KEYBOARD = `这个浏览器用不了语音识别。${KEYBOARD_TIP}`;
/** 有些浏览器能听到声音，却不返回文字也不报错，再试多少次都一样 */
export const NO_TEXT = `听到了声音，但浏览器没有转出文字。${KEYBOARD_TIP}`;
/** 有些浏览器有这个功能却一直不返回，超时就结束 */
export const MAX_LISTEN_MS = 20_000;
const STOP_WAIT_MS = 3_000;

/** 话筒在这台设备上的情况：好用、不好用、还不知道 */
export type VoiceState = "ok" | "failed" | null;

/**
 * 根据这次结果更新记录。只有换键盘才能解决的问题才算“不好用”，没给权限、没出声都不算；
 * 断网是暂时的，也不算。以前好用过的，要连续失败两次才算。
 */
export function nextVoiceState(before: VoiceState, problem: string | undefined, online: boolean): VoiceState {
  if (!problem) return "ok";
  if (!online || !problem.endsWith(KEYBOARD_TIP)) return before;
  return before === "ok" ? null : "failed";
}

export function speechClass(scope: object = globalThis): RecognitionClass | null {
  const s = scope as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return s.SpeechRecognition ?? s.webkitSpeechRecognition ?? null;
}

/** 去掉识别时自动加的句末标点和汉字之间的空格 */
export function cleanSpeech(text: string): string {
  return text.trim()
    .replace(/(?<=[\u4e00-\u9fff，。])\s+(?=[\u4e00-\u9fff])/g, "")
    .replace(/[。．.！!，,、；;\s]+$/, "");
}

function explain(error: string): string {
  switch (error) {
    case "not-allowed": return "没有麦克风权限。请在浏览器的网站设置里允许使用麦克风";
    case "audio-capture": return "没有找到可用的麦克风";
    case "no-speech": return "没听到声音，再点一次话筒试试";
    case "network": return `连不上浏览器的语音服务。${KEYBOARD_TIP}`;
    default: return USE_KEYBOARD;
  }
}

export function listen(Recognizer: RecognitionClass, { onText, onEnd }: Handlers): Session {
  const r = new Recognizer();
  r.lang = "zh-CN";
  r.continuous = false;
  r.interimResults = true;

  let heard = "";
  let problem: string | undefined;
  let spoke = false;
  let done = false;
  let timer: ReturnType<typeof setTimeout>;

  const finish = (message?: string) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    // 已经听到内容就保留，不再报错
    onEnd(heard ? undefined : message);
  };
  const stop = () => {
    if (done) return;
    clearTimeout(timer);
    timer = setTimeout(() => { finish(USE_KEYBOARD); r.abort(); }, STOP_WAIT_MS);
    r.stop();
  };
  const wait = () => { clearTimeout(timer); timer = setTimeout(stop, MAX_LISTEN_MS); };

  r.onstart = () => { if (!done) wait(); }; // 等用户允许麦克风的时间不算在内
  r.onspeechstart = () => { spoke = true; };
  r.onresult = (event) => {
    if (done) return;
    heard = cleanSpeech(Array.from(event.results, (result) => result[0].transcript).join(""));
    if (heard) onText(heard);
  };
  r.onerror = (event) => { problem = explain(event.error); };
  r.onend = () => finish(problem ?? (spoke ? NO_TEXT : "没听到声音，再点一次话筒试试"));

  wait();
  try { r.start(); } catch { finish(USE_KEYBOARD); }
  return {
    stop,
    cancel: () => { if (!done) { done = true; clearTimeout(timer); r.abort(); } },
  };
}
