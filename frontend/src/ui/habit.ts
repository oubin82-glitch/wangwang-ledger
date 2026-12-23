/** 首页的漏记提醒和连续天数 */
import { dayName, daysBetween } from "../parser/date";
import { missedDays, streak } from "../stats/habit";
import { today, type App } from "./app";
import { h, toast } from "./dom";

/** 再早的多半想不起来了，不催 */
const REMEMBER_DAYS = 3;
/** 漏得多时，导入账单比一笔笔补快 */
const MANY_DAYS = 3;

export async function markNoSpend(app: App, day: string): Promise<void> {
  const spent = app.entries.filter((e) => e.date === day && e.type === "支出" && e.counted);
  if (spent.length) { toast(`${dayName(day, today())}已经记了 ${spent.length} 笔支出，不用再标没花钱`); return; }
  const before = app.noSpend;
  await app.ledger.setMeta("noSpend", [...new Set([...before, day])]);
  await app.reload();
  toast(`记下了：${dayName(day, today())}没花钱`, {
    label: "撤销", run: async () => { await app.ledger.setMeta("noSpend", before); await app.reload(); },
  });
}

/** 一次只问最近漏的那天，处理完再问前一天 */
export function missedCard(app: App, writeFor: (day: string) => void): HTMLElement | null {
  const missed = missedDays(app.entries, app.noSpend, today());
  const [latest] = missed;
  if (!latest || daysBetween(latest, today()) > REMEMBER_DAYS) return null;
  const day = dayName(latest, today());
  return h("div", { class: "due", role: "group", "aria-label": "漏记提醒" },
    h("span", { class: "cat", "aria-hidden": "true" }, "🗓️"),
    h("span", { class: "note" }, `${day}没记账`, missed.length >= MANY_DAYS &&
      h("small", {}, `最近 7 天漏了 ${missed.length} 天，`, h("a", { href: "#import" }, "导入账单"), "一次补齐")),
    h("button", { type: "button", class: "link", onclick: () => markNoSpend(app, latest) }, "没花钱"),
    h("button", { type: "button", class: "primary", onclick: () => writeFor(day) }, "补上"));
}

export function slogan(app: App): string {
  const { days, doneToday } = streak(app.entries, app.noSpend, today());
  if (app.ledger.mode === "demo" || days < 2) return "说一句就记好，日子越过越旺";
  return doneToday ? `连续记账 ${days} 天，日子越过越旺` : `已经连续 ${days} 天，今天也记一笔吧`;
}
