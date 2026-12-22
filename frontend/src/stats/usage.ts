import { addDays, toLocalDate } from "../parser/date";
import type { Entry } from "../types";

/** 超过 10 分钟多半是中途离开了，不计入平均耗时 */
const MAX_INPUT_MS = 10 * 60 * 1000;

export interface UsageStats {
  total: number;
  activeDays: number;
  longestStreak: number;
  averageInputMs: number | null;
  editedRate: number | null;
}

/** 使用情况：看“哪天来记过账”，用录入时间而不是账单日期 */
export function usageStats(entries: Entry[]): UsageStats {
  const days = [...new Set(entries.map((e) => toLocalDate(new Date(e.createdAt))))].sort();
  let longest = 0;
  let current = 0;
  days.forEach((day, i) => {
    current = i > 0 && addDays(days[i - 1], 1) === day ? current + 1 : 1;
    longest = Math.max(longest, current);
  });

  const times = entries
    .filter((e) => e.source !== "导入" && e.inputMs !== undefined && e.inputMs <= MAX_INPUT_MS)
    .map((e) => e.inputMs!);
  const parsed = entries.filter((e) => e.source === "一句话");

  return {
    total: entries.length,
    activeDays: days.length,
    longestStreak: longest,
    averageInputMs: times.length ? times.reduce((a, b) => a + b, 0) / times.length : null,
    editedRate: parsed.length ? parsed.filter((e) => e.edited).length / parsed.length : null,
  };
}
