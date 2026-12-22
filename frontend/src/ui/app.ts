import type { Ledger, Mode } from "../db/store";
import { toLocalDate } from "../parser/date";
import type { Budget, FixedBill } from "../plan";
import { learn, type CategoryRule } from "../memory";
import type { Category, Entry, TxType } from "../types";

/** 各页面共用的上下文 */
export interface App {
  ledger: Ledger;
  entries: Entry[];
  /** 分类记忆 */
  rules: CategoryRule[];
  /** 每月预算，没设置时为空 */
  budget: Budget | null;
  /** 固定支出 */
  fixed: FixedBill[];
  /** 从数据库重新读取并刷新当前页面 */
  reload(): Promise<void>;
  switchMode(mode: Mode): Promise<void>;
}

export const today = () => toLocalDate(new Date());

/** 记住用户改的分类，返回记下的关键词；说法太短记不了时返回 null */
export async function remember(app: App, text: string, type: TxType, category: Category): Promise<string | null> {
  const learned = learn(app.rules, text, type, category, Date.now());
  if (!learned) return null;
  app.rules = learned.rules;
  await app.ledger.setRules(app.rules);
  return learned.keyword;
}
