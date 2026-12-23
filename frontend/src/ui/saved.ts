/** 记完以后的提示：写清楚记了什么、记到哪天，能马上改或撤销 */
import { dayName } from "../parser/date";
import { totals } from "../stats/summary";
import type { Entry } from "../types";
import { today, type App } from "./app";
import { money, toast } from "./dom";
import { editEntry } from "./list";

const MAX_NOTE = 12;

export function savedText(entries: Entry[], today: string): string {
  const days = [...new Set(entries.map((e) => dayName(e.date, today)))];
  const to = days.length === 1 && days[0] !== "今天" ? `到${days[0]}` : "";
  if (entries.length === 1) {
    const [{ note, category, type, amountCents, counted }] = entries;
    const name = note.length > MAX_NOTE ? `${note.slice(0, MAX_NOTE)}…` : note || category;
    return `已记${to}：${name} ${type === "收入" && counted ? "+" : ""}${money(amountCents)} 元${!counted ? "，不计入收支" : name === category ? "" : ` · ${category}`}`;
  }
  const { expense, income } = totals(entries);
  const aside = entries.filter((e) => !e.counted).length;
  const sums = [expense && `支出 ${money(expense)} 元`, income && `收入 ${money(income)} 元`,
    aside && `${aside === entries.length ? "都" : `其中 ${aside} 笔`}不计入收支`].filter(Boolean).join("，");
  return `已记${to} ${entries.length} 笔，${sums}${days.length > 1 ? `（${days.join("、")}）` : ""}`;
}

export function savedToast(app: App, entries: Entry[], extra: string, undo: () => Promise<void>): void {
  toast(savedText(entries, today()) + extra, [
    ...(entries.length === 1 ? [{ label: "改", run: () => void editEntry(app, entries[0]) }] : []),
    { label: "撤销", run: () => void undo() },
  ], extra ? 8000 : 5000);
}
