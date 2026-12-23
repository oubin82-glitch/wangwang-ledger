import { applyMemory, type CategoryRule } from "../memory";
import type { Draft, ParserName } from "../types";
import { hasAnyNumber } from "./amount";
import { confirmReasons } from "./confirm";
import { parseByRules } from "./rules";

export interface ParseOutcome {
  drafts: Draft[];
  parser: ParserName;
  /** 需要用户确认的原因；为空就直接入库 */
  confirm: string[];
  /** 给用户看的提示，例如模型不可用 */
  message?: string;
}

const CATEGORY_REASONS = ["分类不明确", "没有识别出分类", "同时像几种分类"];

/** 金额、日期都清楚，只差分类：这时让用户点一下图标就行，不用填整张表 */
export const onlyNeedsCategory = ({ drafts, confirm }: ParseOutcome) =>
  drafts.length > 0 && confirm.length > 0 && confirm.every((reason) => CATEGORY_REASONS.includes(reason));

/** 规则没把握时调用的下一级解析：真实模式是大模型，演示模式是预设结果 */
export type Fallback = (text: string, today: string) => Promise<{ drafts: Draft[]; parser: ParserName }>;

/** 混合解析的主流程：规则（加上分类记忆）→ 大模型 → 手动补全 */
export async function parseText(
  text: string, today: string, fallback: Fallback | null, memory: CategoryRule[] = [],
): Promise<ParseOutcome> {
  const rules = parseByRules(text, today);
  rules.drafts = applyMemory(rules.drafts, memory, text);
  // 分不清收支时先当支出。上次选的是收入，就按收入填好，不用每次重选
  if (rules.drafts.length === 1 && !rules.drafts[0].category && rules.reasons.includes("分不清收入还是支出")) {
    const income = applyMemory([{ ...rules.drafts[0], type: "收入" }], memory, text);
    if (income[0].category) rules.drafts = income;
  }
  // 规则只差分类时，记忆能补上，就不用再问大模型
  if (rules.drafts.length && rules.drafts.every((d) => d.category)) {
    rules.reasons = rules.reasons.filter((r) => !CATEGORY_REASONS.includes(r));
    rules.confident = rules.reasons.length === 0;
  }
  const finish = (drafts: Draft[], parser: ParserName, message?: string): ParseOutcome => ({
    drafts, parser, message, confirm: confirmReasons(drafts, text, today, parser),
  });

  // 一个数字都没有，大模型也变不出金额，省一次调用
  if (rules.confident || !hasAnyNumber(text)) return finish(rules.drafts, "规则");

  let message = "这句话规则没把握，请核对后保存";
  if (fallback) {
    try {
      const result = await fallback(text, today);
      return finish(applyMemory(result.drafts, memory, text), result.parser);
    } catch (error) {
      message = `${error instanceof Error ? error.message : "解析失败"}，请核对后手动保存`;
    }
  }
  const outcome = finish(rules.drafts, "规则", message);
  outcome.confirm = [...new Set([...outcome.confirm, ...rules.reasons])];
  return outcome;
}
