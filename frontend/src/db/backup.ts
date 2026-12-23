import { isRule, type CategoryRule } from "../memory";
import { isValidDate } from "../parser/date";
import { isBudget, isFixedBill, type Budget, type FixedBill } from "../plan";
import { isCategory, type Entry } from "../types";

export const BACKUP_REMIND_DAYS = 7;
/** 没备份的账多了就不等满 7 天 */
export const BACKUP_REMIND_COUNT = 20;
const DAY = 86400000;

/** 账单以外要一起备份的内容：预算、固定支出、标了“没花钱”的日子 */
export interface Plan { budget: Budget | null; fixed: FixedBill[]; noSpend: string[] }

export function toBackupJson(
  entries: Entry[], categoryRules: CategoryRule[], now: number, plan: Plan = { budget: null, fixed: [], noSpend: [] },
): string {
  return JSON.stringify({
    app: "wangwang-ledger", version: 1, exportedAt: now, entries, categoryRules, budget: plan.budget, fixedBills: plan.fixed, noSpend: plan.noSpend,
  }, null, 2);
}

function isEntry(value: unknown): value is Entry {
  const e = value as Entry;
  return Boolean(
    e && typeof e === "object" &&
    typeof e.id === "string" && e.id &&
    Number.isSafeInteger(e.amountCents) && e.amountCents > 0 &&
    (e.type === "支出" || e.type === "收入") &&
    isCategory(e.category) &&
    typeof e.date === "string" && isValidDate(e.date) &&
    typeof e.note === "string" &&
    ["一句话", "手动", "导入"].includes(e.source) &&
    typeof e.counted === "boolean" &&
    Number.isFinite(e.createdAt) && Number.isFinite(e.updatedAt) &&
    (e.transactionId === undefined || typeof e.transactionId === "string") &&
    (e.merchant === undefined || typeof e.merchant === "string"),
  );
}

/** 读取备份。文件有问题就整份拒绝，不做部分恢复。 */
export function parseBackup(text: string): { entries: Entry[]; rules: CategoryRule[] } & Plan {
  let data: { app?: string; version?: number; entries?: unknown[]; categoryRules?: unknown; budget?: unknown; fixedBills?: unknown; noSpend?: unknown };
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("这不是有效的 JSON 文件");
  }
  if (data?.app !== "wangwang-ledger" || data.version !== 1 || !Array.isArray(data.entries)) {
    throw new Error("这不是旺旺记账本的备份文件");
  }
  const bad = data.entries.findIndex((entry) => !isEntry(entry));
  if (bad >= 0) throw new Error(`第 ${bad + 1} 条账单的内容不完整，没有恢复任何数据`);
  const rules = data.categoryRules ?? []; // 旧备份里没有分类记忆
  if (!Array.isArray(rules) || !rules.every(isRule)) throw new Error("分类记忆的内容不完整，没有恢复任何数据");
  // 更早的备份里也没有预算和固定支出
  const budget = data.budget ?? null;
  if (budget !== null && !isBudget(budget)) throw new Error("预算的内容不完整，没有恢复任何数据");
  const fixed = data.fixedBills ?? [];
  if (!Array.isArray(fixed) || !fixed.every(isFixedBill)) throw new Error("固定支出的内容不完整，没有恢复任何数据");
  const noSpend = data.noSpend ?? [];
  if (!Array.isArray(noSpend) || !noSpend.every((day) => typeof day === "string" && isValidDate(day))) {
    throw new Error("没花钱的日子内容不完整，没有恢复任何数据");
  }
  return { entries: data.entries as Entry[], rules, budget, fixed, noSpend };
}

/** 合并备份：同一笔以最后修改的为准，不会删除现有账单 */
export function mergeBackup(existing: Entry[], incoming: Entry[]): { toWrite: Entry[]; skipped: number } {
  const byId = new Map(existing.map((e) => [e.id, e]));
  const idByTransaction = new Map(existing.filter((e) => e.transactionId).map((e) => [e.transactionId, e.id]));
  const toWrite: Entry[] = [];
  for (const entry of incoming) {
    const current = byId.get(entry.id);
    const owner = entry.transactionId ? idByTransaction.get(entry.transactionId) : undefined;
    const sameBillElsewhere = owner !== undefined && owner !== entry.id;
    if (sameBillElsewhere || (current && current.updatedAt >= entry.updatedAt)) continue;
    toWrite.push(entry);
    byId.set(entry.id, entry);
    if (entry.transactionId) idByTransaction.set(entry.transactionId, entry.id);
  }
  return { toWrite, skipped: incoming.length - toWrite.length };
}

/** 该备份时，返回上次备份后新记或改过的笔数；不用提醒时返回 0 */
export function needsBackup(entries: Entry[], lastBackupAt: number | undefined, now: number): number {
  const changed = entries.filter((e) => lastBackupAt === undefined || e.updatedAt > lastBackupAt);
  if (!changed.length) return 0;
  // 不能用 Math.min(...数组)：账单很多时参数过多会报错
  const since = lastBackupAt ?? changed.reduce((min, e) => Math.min(min, e.createdAt), Infinity);
  return changed.length >= BACKUP_REMIND_COUNT || now - since > BACKUP_REMIND_DAYS * DAY ? changed.length : 0;
}

function csvCell(value: string): string {
  // 以 = + - @ 开头的内容会被 Excel 当公式执行，前面加单引号
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(entries: Entry[]): string {
  const rows = entries.map((e) => [
    e.date, e.type, e.category, (e.amountCents / 100).toFixed(2), e.note, e.source, e.counted ? "是" : "否",
  ]);
  const lines = [["日期", "收支", "分类", "金额", "备注", "录入方式", "计入收支"], ...rows];
  // 开头的 BOM 让 Excel 按 UTF-8 打开，中文不乱码
  return "\ufeff" + lines.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
