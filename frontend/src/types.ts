export const CATEGORIES = [
  "餐饮", "交通", "购物", "居住", "娱乐", "医疗", "学习", "人情", "工资", "其他",
] as const;

export type Category = (typeof CATEGORIES)[number];
export type TxType = "支出" | "收入";
export type Source = "一句话" | "手动" | "导入";
export type ParserName = "规则" | "模型" | "预设" | "无";

/** 解析出来、还没入库的一笔账。金额和分类可能缺失，由用户补全。 */
export interface Draft {
  /** 金额按“分”存整数，避免 0.1 + 0.2 这类小数误差 */
  amountCents: number | null;
  type: TxType;
  category: Category | null;
  date: string; // YYYY-MM-DD
  note: string;
  /** 存钱、还信用卡这类只是换个地方放的，为 false；没写就是计入收支 */
  counted?: boolean;
}

/** 已入库的一笔账 */
export interface Entry {
  id: string;
  amountCents: number;
  type: TxType;
  category: Category;
  date: string;
  note: string;
  source: Source;
  parser: ParserName;
  rawText?: string;
  /** 微信 / 支付宝交易单号，带平台前缀，用于导入去重 */
  transactionId?: string;
  /** 导入账单里的商户名，用于分类记忆 */
  merchant?: string;
  /** 是否计入收支 */
  counted: boolean;
  /** 从开始输入到入库的毫秒数，导入的账单没有 */
  inputMs?: number;
  /** 解析结果是否被用户改过 */
  edited: boolean;
  createdAt: number;
  updatedAt: number;
}

export function isCategory(value: unknown): value is Category {
  return CATEGORIES.includes(value as Category);
}
