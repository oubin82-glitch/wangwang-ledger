import type { Ledger, Mode } from "../db/store";
import { toLocalDate } from "../parser/date";
import type { Budget, FixedBill } from "../plan";
import { findRule, learn, type CategoryRule } from "../memory";
import { isMove } from "../parser/transfer";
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
  /** 标了“没花钱”的日子，不算漏记 */
  noSpend: string[];
  /** 从数据库重新读取并刷新当前页面 */
  reload(): Promise<void>;
  /** 切到我的账本时，会把演示账本里自己记的账带过去，返回带了几笔 */
  switchMode(mode: Mode): Promise<number>;
}

export const today = () => toLocalDate(new Date());

/** 记住用户改的分类，返回记下的关键词；说法太短记不了时返回 null */
export async function remember(app: App, text: string, type: TxType, category: Category, counted?: boolean): Promise<string | null> {
  const learned = learn(app.rules, text, type, category, Date.now(), counted);
  if (!learned) return null;
  app.rules = learned.rules;
  await app.ledger.setRules(app.rules);
  return learned.keyword;
}

/** 用户改了什么：“记为购物”“不计入收支” */
export const changeText = ({ category, counted }: { category?: Category; counted?: boolean }) =>
  [category && `记为${category}`, counted !== undefined && (counted ? "计入收支" : "不计入收支")].filter(Boolean).join("，");

/** 存钱、还信用卡这类默认不计入，除非用户选过要计入 */
export const countsIn = (app: App, note: string, type: TxType) => !isMove(note) || Boolean(findRule(app.rules, note, type)?.counted);
