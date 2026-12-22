/** 看板结论：和上一期比、变化主要来自哪里、有没有异常大额。全部由程序计算，不用大模型。 */
import { addDays, daysBetween } from "../parser/date";
import type { Category, Entry, TxType } from "../types";
import { byCategory, inRange, type Preset, type Range } from "./summary";

/** 同一分类至少有这么多笔历史，才判断什么算“平时” */
const MIN_HISTORY = 5;
const UNUSUAL_TIMES = 3;
const SEEN_BEFORE = 0.7;
/** 金额太小的不提醒，例如平时 2 元、这次 8 元 */
const UNUSUAL_MIN_CENTS = 5000;

export interface Comparison {
  current: Range;
  previous: Range;
  /** 本期还没过完，只比到今天 */
  partial: boolean;
}

export interface Unusual { entry: Entry; medianCents: number; times: number }

export interface Insights {
  comparison: Comparison | null;
  /** 不能对比时说明原因 */
  reason: string | null;
  currentCents: number;
  previousCents: number;
  /** 与总变化同方向、变化最大的分类 */
  driver: { category: Category; diffCents: number } | null;
  unusual: Unusual[];
}

function sameDayLastMonth(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1, 0)).getUTCDate(); // 3 月 31 日对应 2 月最后一天
  return new Date(Date.UTC(y, m - 2, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/** 选出公平的对比区间：天数要对得上，不能拿半个月和一整个月比 */
export function comparisonRange(preset: Preset | "自定义", range: Range, today: string): Comparison | null {
  if (preset === "全部" || range.from > today) return null;
  const partial = range.to > today;
  const current = { from: range.from, to: partial ? today : range.to };
  if (preset === "本月") {
    return { current, previous: { from: sameDayLastMonth(range.from), to: sameDayLastMonth(current.to) }, partial };
  }
  if (preset === "上月") {
    const to = addDays(range.from, -1);
    return { current, previous: { from: `${to.slice(0, 7)}-01`, to }, partial };
  }
  if (preset === "今年") {
    const lastYear = (date: string) => `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`.replace("-02-29", "-02-28");
    return { current, previous: { from: lastYear(current.from), to: lastYear(current.to) }, partial };
  }
  const days = daysBetween(current.from, current.to) + 1;
  return { current, previous: { from: addDays(current.from, -days), to: addDays(current.from, -1) }, partial };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/** 比同一分类平时的单笔（中位数）大很多的账单。用中位数，不会被少数几笔大额带偏。 */
export function findUnusual(entries: Entry[], range: Range, type: TxType): Unusual[] {
  const counted = entries.filter((e) => e.counted && e.type === type);
  return inRange(counted, range).flatMap((entry) => {
    if (entry.amountCents < UNUSUAL_MIN_CENTS) return [];
    const others = counted.filter((e) => e.id !== entry.id && e.category === entry.category && e.date <= entry.date);
    if (others.length < MIN_HISTORY) return [];
    // 以前有过差不多的金额，说明是偶尔的正常开销（如每两周聚餐一次），不提醒
    if (others.some((e) => e.amountCents >= entry.amountCents * SEEN_BEFORE)) return [];
    const medianCents = median(others.map((e) => e.amountCents));
    const times = entry.amountCents / medianCents;
    return times >= UNUSUAL_TIMES ? [{ entry, medianCents, times }] : [];
  }).sort((a, b) => b.entry.amountCents - a.entry.amountCents).slice(0, 3);
}

export function buildInsights(entries: Entry[], preset: Preset | "自定义", range: Range, type: TxType, today: string): Insights {
  const unusual = findUnusual(entries, range, type);
  const comparison = comparisonRange(preset, range, today);
  const empty = { comparison, currentCents: 0, previousCents: 0, driver: null, unusual };
  if (!comparison) return { ...empty, reason: null };

  const first = entries.reduce((min, e) => (e.date < min ? e.date : min), "9999-12-31");
  if (first > comparison.previous.to) return { ...empty, reason: "上一期还没有开始记账，暂时没法对比" };
  if (first > comparison.previous.from) return { ...empty, reason: `从 ${first} 才开始记账，上一期不完整，先不对比` };

  const sums = (r: Range) => new Map(byCategory(inRange(entries, r), type).map((c) => [c.category, c.cents]));
  const now = sums(comparison.current);
  const before = sums(comparison.previous);
  const total = (m: Map<Category, number>) => [...m.values()].reduce((a, b) => a + b, 0);
  const currentCents = total(now);
  const previousCents = total(before);

  const direction = Math.sign(currentCents - previousCents);
  const driver = [...new Set([...now.keys(), ...before.keys()])]
    .map((category) => ({ category, diffCents: (now.get(category) ?? 0) - (before.get(category) ?? 0) }))
    .filter((d) => direction !== 0 && Math.sign(d.diffCents) === direction)
    .sort((a, b) => Math.abs(b.diffCents) - Math.abs(a.diffCents))[0] ?? null;
  return { comparison, reason: null, currentCents, previousCents, driver, unusual };
}
