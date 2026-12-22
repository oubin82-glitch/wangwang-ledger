import { addDays } from "../parser/date";
import type { Category, Entry, TxType } from "../types";

export interface Range { from: string; to: string }

export type Preset = "本月" | "上月" | "近30天" | "今年" | "全部";
export const PRESETS: Preset[] = ["本月", "上月", "近30天", "今年", "全部"];

function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export function presetRange(preset: Preset, today: string, entries: Entry[]): Range {
  const month = today.slice(0, 7);
  switch (preset) {
    case "本月": return { from: `${month}-01`, to: monthEnd(month) };
    case "上月": {
      const last = addDays(`${month}-01`, -1);
      return { from: `${last.slice(0, 7)}-01`, to: last };
    }
    case "近30天": return { from: addDays(today, -29), to: today };
    case "今年": return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
    case "全部": {
      const dates = entries.map((e) => e.date).sort();
      return { from: dates[0] ?? today, to: dates.at(-1) ?? today };
    }
  }
}

/** 统计只看“计入收支”的账单 */
export function inRange(entries: Entry[], { from, to }: Range): Entry[] {
  return entries.filter((e) => e.counted && e.date >= from && e.date <= to);
}

export function totals(entries: Entry[]): { income: number; expense: number; balance: number } {
  let income = 0;
  let expense = 0;
  for (const e of entries) {
    if (!e.counted) continue;
    if (e.type === "收入") income += e.amountCents;
    else expense += e.amountCents;
  }
  return { income, expense, balance: income - expense };
}

export function byCategory(entries: Entry[], type: TxType): { category: Category; cents: number; share: number }[] {
  const sums = new Map<Category, number>();
  for (const e of entries) {
    if (e.counted && e.type === type) sums.set(e.category, (sums.get(e.category) ?? 0) + e.amountCents);
  }
  const total = [...sums.values()].reduce((a, b) => a + b, 0);
  return [...sums]
    .map(([category, cents]) => ({ category, cents, share: cents / total }))
    .sort((a, b) => b.cents - a.cents);
}

export interface TrendPoint { label: string; income: number; expense: number }

/** 没有账单的日子也补成 0，折线才不会骗人 */
export function trend(entries: Entry[], range: Range, unit: "日" | "月"): TrendPoint[] {
  const points = new Map<string, TrendPoint>();
  const keyOf = (date: string) => (unit === "日" ? date : date.slice(0, 7));
  for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
    const key = keyOf(date);
    if (!points.has(key)) points.set(key, { label: key, income: 0, expense: 0 });
  }
  for (const e of inRange(entries, range)) {
    const point = points.get(keyOf(e.date))!;
    if (e.type === "收入") point.income += e.amountCents;
    else point.expense += e.amountCents;
  }
  return [...points.values()];
}
