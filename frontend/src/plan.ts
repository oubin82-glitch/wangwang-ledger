/** 预算、固定支出提醒、常用账单。都是纯计算，不碰界面和数据库。 */
import { addDays, daysBetween } from "./parser/date";
import { isMove } from "./parser/transfer";
import { byCategory, inRange, presetRange, totals } from "./stats/summary";
import { isCategory, type Category, type Entry, type TxType } from "./types";

// ---------- 预算 ----------

/** 每月预算，金额单位是分。没设置的就不出现 */
export interface Budget { total: number | null; categories: Partial<Record<Category, number>> }

export interface BudgetLine { limit: number; spent: number; left: number }
export interface BudgetStatus {
  total: BudgetLine | null;
  categories: (BudgetLine & { category: Category })[];
  /** 本月还剩几天，含今天 */
  daysLeft: number;
  /** 从今天起平均每天还能花多少；超支时为 0 */
  perDay: number;
}

export function budgetStatus(budget: Budget | null, entries: Entry[], today: string): BudgetStatus | null {
  if (!budget || (budget.total === null && !Object.keys(budget.categories).length)) return null;
  const range = presetRange("本月", today, entries);
  const month = inRange(entries, range);
  const line = (limit: number, spent: number): BudgetLine => ({ limit, spent, left: limit - spent });
  const total = budget.total === null ? null : line(budget.total, totals(month).expense);
  const spentBy = new Map(byCategory(month, "支出").map((c) => [c.category, c.cents]));
  const daysLeft = daysBetween(today, range.to) + 1;
  return {
    total,
    categories: (Object.entries(budget.categories) as [Category, number][])
      .map(([category, limit]) => ({ category, ...line(limit, spentBy.get(category) ?? 0) })),
    daysLeft,
    perDay: total ? Math.max(0, Math.floor(total.left / daysLeft)) : 0,
  };
}

const isCents = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

export function isBudget(value: unknown): value is Budget {
  const b = value as Budget;
  return Boolean(b && typeof b === "object" && (b.total === null || isCents(b.total)) &&
    b.categories && typeof b.categories === "object" &&
    Object.entries(b.categories).every(([category, cents]) => isCategory(category) && isCents(cents)));
}

// ---------- 固定支出 ----------

export interface FixedBill {
  id: string;
  note: string;
  category: Category;
  amountCents: number;
  /** 每月几号，1–31；当月没有这一天就算月底 */
  day: number;
  /** 已经处理（记上或跳过）到哪个月，YYYY-MM */
  handled: string;
}

/** 到今天为止，最近一次到期是哪天 */
export function lastDue(day: number, today: string): string {
  const inMonth = (month: string) => {
    const [y, m] = month.split("-").map(Number);
    const end = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${month}-${String(Math.min(day, end)).padStart(2, "0")}`;
  };
  const current = inMonth(today.slice(0, 7));
  return current <= today ? current : inMonth(addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7));
}

/** 新加的固定支出：今天之前的那次当作已经付过，不补提醒 */
export const handledBefore = (day: number, today: string) => lastDue(day, addDays(today, -1)).slice(0, 7);

export interface DueBill { bill: FixedBill; date: string; maybeRecorded: boolean }

/** 到期还没处理的。很久没打开时只提醒最近一次，不一下子冒出好几个月 */
export function dueBills(bills: FixedBill[], entries: Entry[], today: string): DueBill[] {
  return bills
    .map((bill) => ({ bill, date: lastDue(bill.day, today) }))
    .filter(({ bill, date }) => date.slice(0, 7) > bill.handled)
    .map(({ bill, date }) => ({
      bill, date,
      // 可能已经手动记过或从账单导入了，提醒用户别重复
      maybeRecorded: entries.some((e) => e.type === "支出" && e.amountCents === bill.amountCents &&
        Math.abs(daysBetween(date, e.date)) <= 3),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function isFixedBill(value: unknown): value is FixedBill {
  const f = value as FixedBill;
  return Boolean(f && typeof f === "object" && typeof f.id === "string" && f.id &&
    typeof f.note === "string" && f.note && isCategory(f.category) && isCents(f.amountCents) &&
    Number.isInteger(f.day) && f.day >= 1 && f.day <= 31 &&
    typeof f.handled === "string" && /^\d{4}-\d{2}$/.test(f.handled));
}

/** 恢复备份时合并：同一条以处理得更晚的为准，避免已经记过的又提醒 */
export function mergeFixed(current: FixedBill[], incoming: FixedBill[]): FixedBill[] {
  const merged = new Map(current.map((f) => [f.id, f]));
  for (const f of incoming) {
    const mine = merged.get(f.id);
    if (!mine) merged.set(f.id, f);
    else if (f.handled > mine.handled) merged.set(f.id, { ...mine, handled: f.handled });
  }
  return [...merged.values()];
}

// ---------- 常用账单 ----------

export interface Frequent { note: string; category: Category; type: TxType; amountCents: number }

const RECENT_DAYS = 30;
const MIN_TIMES = 3;

/**
 * 近 30 天自己记过至少 3 次的账，金额取最常见的那个（一样多就取最近的）。
 * 导入的不算：下次导入还会有，一键记会重复。存钱、还信用卡本来就不计入收支，也算常用。
 */
export function frequentBills(entries: Entry[], today: string, limit = 4): Frequent[] {
  const from = addDays(today, -(RECENT_DAYS - 1));
  const groups = new Map<string, Entry[]>();
  for (const e of entries) {
    if (e.source === "导入" || !(e.counted || isMove(e.note)) || !e.note || e.date < from || e.date > today) continue;
    const key = JSON.stringify([e.note, e.category, e.type]);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const found: (Frequent & { times: number })[] = [];
  for (const group of groups.values()) {
    if (group.length < MIN_TIMES) continue;
    const newestFirst = [...group].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    const times = new Map<number, number>();
    for (const e of newestFirst) times.set(e.amountCents, (times.get(e.amountCents) ?? 0) + 1);
    const [amountCents] = [...times].reduce((best, item) => (item[1] > best[1] ? item : best));
    const { note, category, type } = newestFirst[0];
    found.push({ note, category, type, amountCents, times: group.length });
  }
  return found.sort((a, b) => b.times - a.times).slice(0, limit).map(({ times: _, ...bill }) => bill);
}
