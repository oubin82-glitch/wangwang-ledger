import { askModel, askQuery, getAccessCode } from "../api";
import { needsBackup } from "../db/backup";
import { DEMO_EXAMPLES, demoFallback, EXAMPLES, QUESTIONS } from "../demo/data";
import { isOwn } from "../demo/own";
import { onlyNeedsCategory, parseText } from "../parser";
import { looksLikeQuestion, understand } from "../query/parse";
import { runQuery } from "../query/run";
import { listen, nextVoiceState, speechClass, type Session, type VoiceState } from "../speech";
import { noSpendDay } from "../stats/habit";
import { inRange, presetRange, totals } from "../stats/summary";
import type { Draft, Entry, ParserName, Source } from "../types";
import { answerCard } from "./answer";
import { changeText, remember, today, type App } from "./app";
import { backUp } from "./backup";
import { h, money, toast } from "./dom";
import { openForm } from "./form";
import { markNoSpend, missedCard, slogan } from "./habit";
import { lineIcon } from "./icons";
import { entryList } from "./list";
import { keepSafeNotice } from "./install";
import { budgetCard, dueList, frequentRow } from "./plan";
import { savedToast } from "./saved";

/** 在演示账本里记自己的账之前先问一次；选了“只是试试”，这次打开就不再问 */
let justTrying = false;
function askWhere(): Promise<"mine" | "demo" | null> {
  return new Promise((resolve) => {
    const finish = (result: "mine" | "demo" | null) => { dialog.close(); dialog.remove(); resolve(result); };
    const dialog = h("dialog", { onclose: () => finish(null) },
      h("h2", {}, "这笔记到哪里？"),
      h("p", {}, "现在是演示账本，里面都是虚构的示例。记真实的账，请用“我的账本”，那里只有你自己的账。"),
      h("div", { class: "actions" },
        h("button", { type: "button", onclick: () => finish("demo") }, "只是试试"),
        h("button", { type: "button", class: "primary", onclick: () => finish("mine") }, "记到我的账本")));
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector<HTMLButtonElement>(".primary")!.focus();
  });
}

/** 返回 false 表示用户没选，这笔先不记；carried 是顺便带过来的笔数 */
async function chooseLedger(app: App): Promise<{ carried: number } | false> {
  if (app.ledger.mode === "mine" || justTrying) return { carried: 0 };
  const where = await askWhere();
  if (!where) return false;
  if (where === "mine") return { carried: await app.switchMode("mine") };
  justTrying = true;
  return { carried: 0 };
}

interface SaveInfo { source: Source; parser: ParserName; rawText?: string; startedAt: number; edited: boolean }

/** 用户在确认卡片里改了或补了分类，就记下来 */
async function learnFrom(app: App, shown: Draft[], saved: Draft[]): Promise<string[]> {
  if (shown.length !== saved.length) return []; // 删掉了其中一笔，对不上号就不猜
  const learned: string[] = [];
  for (const [i, d] of saved.entries()) {
    const change = {
      ...(d.category !== shown[i].category && { category: d.category! }),
      ...(d.counted !== shown[i].counted && shown[i].counted !== undefined && { counted: d.counted }),
    };
    if (!Object.keys(change).length) continue;
    const keyword = await remember(app, d.note, d.type, d.category!, change.counted);
    if (keyword) learned.push(`“${keyword}”${changeText(change)}`);
  }
  return learned;
}

async function save(
  app: App, drafts: Draft[], info: SaveInfo, shown: Draft[] = drafts, onUndo?: () => void, carried = 0,
): Promise<void> {
  const now = Date.now();
  const entries: Entry[] = drafts.map((d, i) => ({
    id: crypto.randomUUID(), amountCents: d.amountCents!, type: d.type, category: d.category!, date: d.date,
    note: d.note, source: info.source, parser: info.parser, rawText: info.rawText, counted: d.counted ?? true,
    inputMs: now - info.startedAt, edited: info.edited, createdAt: now + i, updatedAt: now,
  }));
  const rulesBefore = app.rules;
  await app.ledger.put(entries);
  const learned = await learnFrom(app, shown, drafts);
  await app.reload();
  // 请浏览器不要在空间不足时清掉账单
  if (app.ledger.mode === "mine") void navigator.storage?.persist?.();

  const extra = [carried && `之前在演示账本记的 ${carried} 笔也带过来了`, learned.length && `以后${learned.join("，")}`];
  savedToast(app, entries, extra.filter(Boolean).map((text) => `。${text}`).join(""), async () => {
    await app.ledger.remove(entries.map((e) => e.id));
    if (learned.length) await app.ledger.setRules(rulesBefore);
    await app.reload();
    onUndo?.();
  });
}

/** 切换页面时保留没提交的文字；两个账本分开存，真实内容不会带进演示模式 */
const UNSENT_KEY = "wangwang-unsent";
const unsent = {
  demo: "",
  // 手机切到别的应用时网页可能被系统关掉，所以写了一半的话要存下来
  get mine() { return localStorage.getItem(UNSENT_KEY) ?? ""; },
  set mine(text: string) { if (text) localStorage.setItem(UNSENT_KEY, text); else localStorage.removeItem(UNSENT_KEY); },
};

/** 话筒在这台设备上好不好用，只记在本机 */
const VOICE_KEY = "wangwang-voice";

/** 正在进行的语音识别。换页面、换账本或开始打字时要停掉 */
let listening: Session | null = null;
window.addEventListener("hashchange", () => { listening?.cancel(); listening = null; });

export async function renderHome(app: App): Promise<HTMLElement> {
  listening?.cancel();
  listening = null;
  const mode = app.ledger.mode;
  const demo = mode === "demo";
  let startedAt = 0;
  let busy = false;

  const input = h("textarea", {
    id: "quick-input", rows: 2, maxlength: 200, enterkeyhint: "done", autocomplete: "off",
    placeholder: "记账：昨天和同事吃饭 AA 80 元\n查账：上个月吃饭花了多少", "aria-label": "一句话记账或查账", value: unsent[mode],
    oninput: () => { cancelMic(); micStatus.replaceChildren(); unsent[mode] = input.value; if (!startedAt) startedAt = Date.now(); label(); },
    onkeydown: (event: KeyboardEvent) => {
      // 中文输入法选词时也会触发回车，要排除
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); void submit(); }
    },
  });
  const button = h("button", { type: "button", class: "primary big", onclick: () => submit() }, "记一笔");
  const answer = h("div", {});
  /** 按钮文字跟着输入变，提交前就知道是记账还是查账 */
  const label = () => { button.textContent = looksLikeQuestion(input.value) ? "查一下" : "记一笔"; };
  label();

  const micLabel = h("span", { class: "sr-only" }, "语音输入");
  const mic = h("button", { type: "button", class: "mic", onclick: () => speak() }, lineIcon("mic"), micLabel);
  const micStatus = h("p", { class: "hint mic-status", role: "status" });
  const showMic = (on: boolean) => {
    mic.classList.toggle("on", on);
    micLabel.textContent = on ? "说完了" : "语音输入";
    micStatus.textContent = on ? "请说话，说完会自动停。声音由浏览器转成文字，可能会上传给浏览器厂商，本应用不保存录音" : "";
  };
  const cancelMic = () => {
    if (!listening) return;
    listening.cancel();
    listening = null;
    showMic(false);
  };

  /** 弹出键盘，并在输入框下面提示。不用底部提示条，因为会被键盘挡住 */
  function useKeyboard(canRetry: boolean): void {
    input.focus();
    const phone = matchMedia("(pointer: coarse)").matches;
    micStatus.replaceChildren(
      phone ? "点键盘上的话筒说话，说完点“记一笔”" : "按 Win+H 用系统自带的语音输入，说完点“记一笔”",
      canRetry ? h("button", { type: "button", class: "link", onclick: () => speak(true) }, "再试话筒") : "");
  }

  /** 只把话变成文字填进输入框，不自动入库：金额听错了还来得及改 */
  function speak(retry = false): void {
    if (busy) return;
    if (listening) { listening.stop(); return; }
    const Recognizer = speechClass(window);
    if (!Recognizer) { useKeyboard(false); return; }
    // 失败过就不再让人白等，直接用键盘
    if (!retry && localStorage.getItem(VOICE_KEY) === "failed") { useKeyboard(true); return; }
    const before = input.value.trim();
    if (!startedAt) startedAt = Date.now();
    showMic(true);
    let ended = false;
    const session = listen(Recognizer, {
      onText: (text) => { input.value = (before ? `${before}，${text}` : text).slice(0, 200); unsent[mode] = input.value; label(); },
      onEnd: (problem) => {
        ended = true;
        listening = null;
        showMic(false);
        const state = nextVoiceState(localStorage.getItem(VOICE_KEY) as VoiceState, problem, navigator.onLine);
        if (state) localStorage.setItem(VOICE_KEY, state); else localStorage.removeItem(VOICE_KEY);
        if (problem) { if (!input.value) startedAt = 0; toast(problem, undefined, 6000); } else button.focus();
      },
    });
    if (!ended) listening = session;
  }

  async function ask(question: string): Promise<void> {
    try {
      const { query, by } = await understand(question, today(), app.entries, !demo && getAccessCode() ? askQuery : null);
      const close = () => answer.replaceChildren();
      answer.replaceChildren(answerCard(app, question, query, runQuery(query, app.entries, today()), by, close));
      unsent[mode] = "";
      input.value = "";
      startedAt = 0;
    } catch (error) {
      answer.replaceChildren(h("p", { class: "notice", role: "alert" }, error instanceof Error ? error.message : "查询失败"));
    }
  }

  /** 把文字填进输入框，由用户接着写或直接提交 */
  const fill = (text: string) => {
    cancelMic();
    input.value = text;
    unsent[mode] = text;
    startedAt = Date.now();
    label();
    input.focus();
  };

  const restore = (text: string) => {
    unsent[app.ledger.mode] = text; // 记的时候可能换了账本
    const current = document.querySelector<HTMLTextAreaElement>("#quick-input");
    if (current) { current.value = text; current.focus(); }
  };

  async function submit(): Promise<void> {
    if (busy) return;
    cancelMic();
    const text = input.value.trim();
    if (!text) { toast("先写点什么，比如“早餐 8 块”"); input.focus(); return; }
    busy = true;
    button.disabled = true;
    button.textContent = "解析中…";
    const begin = startedAt || Date.now();
    try {
      if (looksLikeQuestion(text)) { await ask(text); return; }
      answer.replaceChildren();
      const quietDay = noSpendDay(text, today());
      if (quietDay) {
        unsent[mode] = "";
        input.value = "";
        startedAt = 0;
        await markNoSpend(app, quietDay);
        return;
      }
      const fallback = demo ? demoFallback : getAccessCode() ? askModel : null;
      const outcome = await parseText(text, today(), fallback, app.rules);
      let drafts: Draft[] | null = outcome.drafts;
      let edited = false;
      let shown: Draft[] = outcome.drafts;

      if (outcome.confirm.length || !outcome.drafts.length) {
        shown = outcome.drafts.length ? outcome.drafts
          : [{ amountCents: null, type: "支出", category: null, date: today(), note: text.slice(0, 100) }];
        drafts = await openForm(onlyNeedsCategory(outcome)
          ? { title: shown.length > 1 ? "这几笔算哪一类？" : "这笔算哪一类？", drafts: shown, quick: true }
          : {
            title: "核对一下", drafts: shown, reasons: outcome.confirm,
            message: outcome.message ?? (outcome.drafts.length ? undefined : "没看懂这句话里的账，可以手动补全，或点取消"),
          });
        if (!drafts) return; // 取消时保留原文
        edited = JSON.stringify(drafts) !== JSON.stringify(shown);
      }
      const place = DEMO_EXAMPLES.includes(text) ? { carried: 0 } : await chooseLedger(app);
      if (!place) return; // 没选就保留原文
      unsent[mode] = "";
      input.value = "";
      startedAt = 0;
      await save(app, drafts, { source: "一句话", parser: outcome.parser, rawText: text, startedAt: begin, edited }, shown, () => restore(text), place.carried);
      // 电脑上可以接着打下一笔；手机上不再弹键盘，不然会盖住刚记好的提示
      if (matchMedia("(pointer: fine)").matches) document.querySelector<HTMLTextAreaElement>("#quick-input")?.focus();
    } catch (error) {
      toast(`没有保存成功：${error instanceof Error ? error.message : "未知错误"}`);
    } finally {
      busy = false;
      button.disabled = false;
      label();
    }
  }

  async function manual(): Promise<void> {
    const place = await chooseLedger(app);
    if (!place) return;
    const begin = Date.now();
    const drafts = await openForm({
      title: "手动记账", counted: true, drafts: [{ amountCents: null, type: "支出", category: null, date: today(), note: "" }],
    });
    if (drafts) await save(app, drafts, { source: "手动", parser: "无", startedAt: begin, edited: false }, drafts, undefined, place.carried);
  }

  const month = totals(inRange(app.entries, presetRange("本月", today(), app.entries)));
  const day = totals(inRange(app.entries, { from: today(), to: today() }));
  const remind = demo ? 0 : needsBackup(app.entries, await app.ledger.getMeta<number>("lastBackupAt"), Date.now());
  const recent = app.entries.slice(0, 6);
  const own = demo ? app.entries.filter(isOwn).length : 0;

  return h("section", {},
    h("p", { class: "slogan" }, slogan(app)),
    h("div", { class: "quick" }, input, h("div", { class: "quick-actions" }, button, mic,
      h("button", { type: "button", onclick: manual }, "手动记账")), micStatus),
    answer,
    own > 0 && h("p", { class: "notice" }, `你在演示账本里记了 ${own} 笔自己的账，和示例混在一起。`,
      h("button", { type: "button", class: "link", onclick: () => app.switchMode("mine") }, "搬到我的账本")),
    !demo && keepSafeNotice(app.entries.length > 0),
    remind > 0 && h("p", { class: "notice" },
      `有 ${remind} 笔账还没备份。账单只在这台设备里，清除浏览器数据就没了。`,
      h("button", { type: "button", class: "link", onclick: () => backUp(app) }, "现在备份")),
    missedCard(app, (day) => fill(input.value.startsWith(day) ? input.value : day + input.value)),
    dueList(app),
    frequentRow(app),
    h("div", { class: "chips examples", "aria-label": "示例" }, (demo ? DEMO_EXAMPLES : app.entries.length ? QUESTIONS : EXAMPLES).map((example) =>
      h("button", { type: "button", onclick: () => fill(example) }, example))),
    h("div", { class: "tiles" },
      h("div", {}, h("span", {}, "今日支出"), h("strong", {}, money(day.expense))),
      h("div", {}, h("span", {}, "本月支出"), h("strong", {}, money(month.expense))),
      h("div", {}, h("span", {}, "本月收入"), h("strong", {}, money(month.income)))),
    budgetCard(app),
    h("h2", {}, "最近记录"),
    recent.length ? entryList(app, recent, app.entries) : h("p", { class: "empty" }, "还没有账单。在上面写一句话，就能记下第一笔。"),
    !demo && h("p", { class: "hint" }, getAccessCode()
      ? "账单只存在本机。规则看不懂的句子会发送给智谱大模型，请不要填写银行卡号、身份证号等信息。"
      : "账单只存在本机。目前只用本地规则解析，复杂的句子会请你手动补全。"));
}
