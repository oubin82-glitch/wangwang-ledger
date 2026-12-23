/** 哪几天漏了记账、连续记了多少天。都是纯计算，不碰界面和数据库。 */
import { addDays, extractDate, toLocalDate } from "../parser/date";
import type { Entry } from "../types";

const LOOK_BACK_DAYS = 7;

/** 第一次来记账是哪天。导入的旧账日期更早，但那时还没开始用，不能算漏记 */
function firstUse(entries: Entry[]): string | null {
  if (!entries.length) return null;
  return toLocalDate(new Date(entries.reduce((min, e) => Math.min(min, e.createdAt), Infinity)));
}

/** 有账，或标了“没花钱”的日子。后来补上的也算 */
function coveredDays(entries: Entry[], noSpend: string[], today: string): Set<string> {
  const first = firstUse(entries);
  return new Set(first ? [...entries.map((e) => e.date), ...noSpend].filter((day) => day >= first && day <= today) : []);
}

/** 最近 7 天里漏掉的日子，从近到远，不含今天 */
export function missedDays(entries: Entry[], noSpend: string[], today: string): string[] {
  const first = firstUse(entries);
  const covered = coveredDays(entries, noSpend, today);
  return Array.from({ length: LOOK_BACK_DAYS }, (_, i) => addDays(today, -i - 1))
    .filter((day) => first && day >= first && !covered.has(day));
}

/** 现在连续了多少天。今天还没记不算断，从昨天往前数 */
export function streak(entries: Entry[], noSpend: string[], today: string): { days: number; doneToday: boolean } {
  const covered = coveredDays(entries, noSpend, today);
  const doneToday = covered.has(today);
  let days = 0;
  for (let day = doneToday ? today : addDays(today, -1); covered.has(day); day = addDays(day, -1)) days += 1;
  return { days, doneToday };
}

export function longestStreak(entries: Entry[], noSpend: string[], today: string): number {
  const covered = coveredDays(entries, noSpend, today);
  let longest = 0;
  let current = 0;
  for (const day of [...covered].sort()) {
    current = covered.has(addDays(day, -1)) ? current + 1 : 1;
    longest = Math.max(longest, current);
  }
  return longest;
}

/** 说的要是一整天；“午饭没花钱”只是午饭，不算 */
const NO_SPEND =
  /^(?:我|在家|宅家|没出门|一?整天|一天|全天|[都也又]|啥|什么)*(?:没有?(?:花(?:过|什么|一分)?钱?|消费|支出|开销)|[零无](?:消费|支出|开销)|一分(?:钱)?[都也]?没花)[了过]?$/;

/** “昨天没花钱”说的是哪天；不是这个意思，或者日期定不下来时返回 null */
export function noSpendDay(text: string, today: string): string | null {
  const { date, uncertain, rest } = extractDate(text, today);
  if (uncertain || /\d/.test(rest) || !NO_SPEND.test(rest.replace(/[\s，。！~,.!]+/g, ""))) return null;
  return date ?? today;
}
