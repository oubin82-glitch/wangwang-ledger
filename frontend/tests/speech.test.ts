import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseText } from "../src/parser";
import { cleanSpeech, listen, MAX_LISTEN_MS, nextVoiceState, NO_TEXT, speechClass, USE_KEYBOARD, type Recognition } from "../src/speech";

/** 假的浏览器识别器，由测试决定什么时候返回什么 */
class Fake implements Recognition {
  static last: Fake;
  static failStart = false;
  lang = ""; continuous = true; interimResults = false;
  onstart: Recognition["onstart"] = null;
  onspeechstart: Recognition["onspeechstart"] = null;
  onresult: Recognition["onresult"] = null;
  onerror: Recognition["onerror"] = null;
  onend: Recognition["onend"] = null;
  start = vi.fn(() => { if (Fake.failStart) throw new Error("InvalidStateError"); });
  stop = vi.fn();
  abort = vi.fn();
  constructor() { Fake.last = this; }
  say(...parts: string[]) { this.onresult?.({ results: parts.map((transcript) => [{ transcript }]) }); }
}

function begin() {
  const onText = vi.fn();
  const onEnd = vi.fn();
  const session = listen(Fake, { onText, onEnd });
  return { onText, onEnd, session, r: Fake.last };
}

beforeEach(() => { vi.useFakeTimers(); Fake.failStart = false; });
afterEach(() => { vi.useRealTimers(); });

describe("语音识别", () => {
  it("边说边更新文字，正常结束不报错", () => {
    const { onText, onEnd, r } = begin();
    expect(r.lang).toBe("zh-CN");
    r.onstart?.();
    r.say("早餐");
    r.say("早餐", "八块。");
    r.onend?.();
    expect(onText.mock.calls).toEqual([["早餐"], ["早餐八块"]]);
    expect(onEnd.mock.calls).toEqual([[undefined]]);
  });

  it.each([
    ["not-allowed", "麦克风权限"], ["audio-capture", "麦克风"], ["no-speech", "没听到"],
    ["network", "键盘上的话筒"], ["service-not-allowed", "键盘上的话筒"], ["language-not-supported", "键盘上的话筒"],
  ])("出错 %s 时说明怎么办，并且只提示一次", (error, words) => {
    const { onEnd, r } = begin();
    r.onerror?.({ error });
    r.onend?.();
    r.onend?.();
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd.mock.calls[0][0]).toContain(words);
  });

  it("已经听到内容后才出错，保留内容", () => {
    const { onEnd, r } = begin();
    r.say("打车25");
    r.onerror?.({ error: "network" });
    r.onend?.();
    expect(onEnd).toHaveBeenCalledWith(undefined);
  });

  it("听到声音却没有文字时，建议换键盘话筒", () => {
    const { onEnd, r } = begin();
    r.onspeechstart?.();
    r.onend?.();
    expect(onEnd.mock.calls).toEqual([[NO_TEXT]]);
  });

  it("浏览器一直没反应时会超时结束", () => {
    const { onEnd, r } = begin();
    vi.advanceTimersByTime(MAX_LISTEN_MS);
    expect(r.stop).toHaveBeenCalled();
    vi.advanceTimersByTime(3000);
    expect(r.abort).toHaveBeenCalled();
    expect(onEnd.mock.calls).toEqual([[USE_KEYBOARD]]);
  });

  it("主动取消后，迟到的结果不再写进输入框", () => {
    const { onText, onEnd, session, r } = begin();
    session.cancel();
    r.say("早餐八块");
    r.onend?.();
    vi.advanceTimersByTime(60_000);
    expect(onText).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
  });

  it("启动就失败时给出提示", () => {
    Fake.failStart = true;
    expect(begin().onEnd).toHaveBeenCalledWith(USE_KEYBOARD);
  });

  it("认得带前缀的浏览器，不支持时返回空", () => {
    expect(speechClass({ webkitSpeechRecognition: Fake })).toBe(Fake);
    expect(speechClass({})).toBeNull();
  });
});

describe("记住话筒好不好用", () => {
  const problemOf = (error: string) => {
    const { onEnd, r } = begin();
    r.onerror?.({ error });
    r.onend?.();
    return onEnd.mock.calls[0][0] as string;
  };

  it.each(["network", "service-not-allowed", "language-not-supported"])("%s 失败一次就记住", (error) =>
    expect(nextVoiceState(null, problemOf(error), true)).toBe("failed"));
  it.each(["not-allowed", "no-speech", "audio-capture"])("%s 是能自己解决的，不记", (error) =>
    expect(nextVoiceState(null, problemOf(error), true)).toBeNull());

  it("断网时失败不算，已经记住的不变", () => {
    expect(nextVoiceState(null, NO_TEXT, false)).toBeNull();
    expect(nextVoiceState("failed", NO_TEXT, false)).toBe("failed");
  });
  it("识别成功后恢复；以前好用的，连续失败两次才算不好用", () => {
    expect(nextVoiceState("failed", undefined, true)).toBe("ok");
    const once = nextVoiceState("ok", NO_TEXT, true);
    expect(once).toBeNull();
    expect(nextVoiceState(once, NO_TEXT, true)).toBe("failed");
  });
});

describe("语音文字接上记账", () => {
  it.each([
    ["早餐 八块。", "早餐八块"], ["昨天 打车 25 元！", "昨天打车 25 元"], ["  ", ""], ["买菜35.5", "买菜35.5"],
  ])("整理 %s", (raw, expected) => expect(cleanSpeech(raw)).toBe(expected));

  it.each<[string, number[]]>([
    ["早餐八块打车二十五。", [800, 2500]], ["昨天和同事吃饭 aa80元。", [8000]], ["买菜三十五块五。", [3550]], ["打车花了二十五块钱。", [2500]],
  ])("%s 能直接记", async (said, cents) => {
    const outcome = await parseText(cleanSpeech(said), "2026-12-22", null);
    expect(outcome.drafts.map((d) => d.amountCents)).toEqual(cents);
    expect(outcome.confirm).toEqual([]);
  });
});
