import type { Draft, ParserName } from "../types";
import { findAmounts } from "./amount";
import { extractDate, isValidDate } from "./date";
import { withoutMoves } from "./transfer";

export const CONFIRM_ABOVE_CENTS = 1000 * 100;

/** 这些情况是否真的算收支，要由用户判断 */
const AMBIGUOUS = /还我|退款|退了|退回|报销|借|还款|还钱|还了|押金|垫付|代付|转账|给.{1,6}转(?!角)/;

/**
 * 判断要不要弹确认卡片，返回需要确认的原因；空数组表示可以直接入库。
 * 只看程序能核对的事实，不采用模型自己说的“把握有多大”。
 */
export function confirmReasons(drafts: Draft[], rawText: string, today: string, parser: ParserName): string[] {
  const reasons = new Set<string>();
  for (const draft of drafts) {
    if (draft.amountCents === null) reasons.add("缺少金额");
    else if (draft.amountCents <= 0) reasons.add("金额必须大于 0");
    else if (draft.amountCents > CONFIRM_ABOVE_CENTS) reasons.add("金额超过 1000 元");
    if (!draft.category) reasons.add("分类不明确");
    if (!isValidDate(draft.date)) reasons.add("日期不正确");
    else if (draft.date > today) reasons.add("日期在未来");
  }
  if (AMBIGUOUS.test(withoutMoves(rawText, drafts))) reasons.add("涉及退款、借还、转账或报销");

  // 模型的结果要能在原文里找到依据，找不到就请用户看一眼
  if (parser === "模型" || parser === "预设") {
    const { rest, date, uncertain } = extractDate(rawText, today);
    const said = findAmounts(rest).map((amount) => amount.cents);
    if (drafts.some((d) => d.amountCents !== null && !said.includes(d.amountCents))) {
      reasons.add("金额是推算出来的");
    }
    if (drafts.length !== said.length) reasons.add("笔数和原文的金额个数不一致");
    if (uncertain) reasons.add("日期不明确");
    else if (drafts.length === 1 && drafts[0].date !== (date ?? today)) reasons.add("日期和原文对不上");
  }
  return [...reasons];
}
