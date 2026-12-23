/** 按查询条件从账本里算出答案。所有数字都在这里由程序计算，不经过大模型。 */
import { addDays, daysBetween } from "../parser/date";
import { byCategory, presetRange, totals, type Range } from "../stats/summary";
import type { Category, Entry } from "../types";
import { matchesKeyword, type Query } from "./parse";

export interface Answer {
  range: Range;
  /** 用到的全部条件，原样显示给用户核对 */
  conditions: string[];
  /** 符合条件的账单，最大一笔时按金额从大到小 */
  entries: Entry[];
  totalCents: number;
  /** 计算日均用的天数，不含还没到的日子 */
  days: number;
  /** 符合条件、但不计入收支的账单 */
  aside: Entry[];
  balance: { income: number; expense: number; balance: number };
  ranking: { category: Category; cents: number; share: number }[];
}

export function periodRange(q: Query, today: string, entries: Entry[]): Range {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
  const monday = addDays(today, 1 - weekday);
  switch (q.period) {
    case "今天": return { from: today, to: today };
    case "昨天": return { from: addDays(today, -1), to: addDays(today, -1) };
    case "本周": return { from: monday, to: addDays(monday, 6) };
    case "上周": return { from: addDays(monday, -7), to: addDays(monday, -1) };
    case "上月": case "今年": case "全部": return presetRange(q.period, today, entries);
    case "去年": {
      const year = Number(today.slice(0, 4)) - 1;
      return { from: `${year}-01-01`, to: `${year}-12-31` };
    }
    case "近几天": return { from: addDays(today, 1 - (q.days ?? 30)), to: today };
    case "指定日期": return { from: q.from!, to: q.to! };
    case "本月": case "未提到": return presetRange("本月", today, entries);
  }
}

const yuan = (cents: number) => `${cents / 100} 元`;

function describe(q: Query, range: Range, onlyAside: boolean): string[] {
  const dates = range.from === range.to ? range.from : `${range.from} 至 ${range.to}`;
  const name = q.period === "近几天" ? `近 ${q.days ?? 30} 天` : q.period;
  return [
    q.period === "指定日期" ? `时间：${dates}`
      : q.period === "未提到" ? `时间：${dates}（没说时间，默认本月）` : `时间：${name}（${dates}）`,
    onlyAside ? "收支：不计入" : q.metric === "结余" ? "收支：全部" : `收支：${q.type}`,
    q.category && `分类：${q.category}`,
    q.keyword && `备注或商户包含：${q.keyword}`,
    q.minCents !== null && (q.minExclusive ? `单笔超过 ${yuan(q.minCents)}` : `单笔 ${yuan(q.minCents)}及以上`),
    q.maxCents !== null && (q.maxExclusive ? `单笔低于 ${yuan(q.maxCents)}` : `单笔 ${yuan(q.maxCents)}及以下`),
  ].filter((c): c is string => Boolean(c));
}

export function runQuery(q: Query, all: Entry[], today: string): Answer {
  const range = periodRange(q, today, all);
  const matched = all.filter((e) => e.date >= range.from && e.date <= range.to &&
    (!q.category || e.category === q.category) &&
    (!q.keyword || matchesKeyword(e, q.keyword)) &&
    (q.minCents === null || (q.minExclusive ? e.amountCents > q.minCents : e.amountCents >= q.minCents)) &&
    (q.maxCents === null || (q.maxExclusive ? e.amountCents < q.maxCents : e.amountCents <= q.maxCents)));
  const filtered = matched.filter((e) => e.counted);
  const aside = matched.filter((e) => !e.counted);
  const ofType = (list: Entry[]) => list.filter((e) => e.type === q.type);
  // 专门问存钱、还信用卡，或者找到的都不计入收支：照样算给用户看
  const onlyAside = q.aside || (Boolean(q.keyword) && !filtered.length && aside.length > 0 && !["结余", "分类排行"].includes(q.metric));
  const entries = onlyAside ? (ofType(aside).length ? ofType(aside) : [...aside]) : q.metric === "结余" ? filtered : ofType(filtered);
  if (q.metric === "最大一笔") entries.sort((a, b) => b.amountCents - a.amountCents);

  const lastDay = range.to < today ? range.to : today;
  return {
    range, conditions: describe(q, range, onlyAside), entries, aside,
    totalCents: entries.reduce((sum, e) => sum + e.amountCents, 0),
    days: Math.max(1, daysBetween(range.from, lastDay) + 1),
    balance: totals(filtered),
    ranking: byCategory(entries, q.type),
  };
}
