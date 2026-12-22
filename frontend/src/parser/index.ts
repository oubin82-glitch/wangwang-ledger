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

/** 规则没把握时调用的下一级解析：真实模式是大模型，演示模式是预设结果 */
export type Fallback = (text: string, today: string) => Promise<{ drafts: Draft[]; parser: ParserName }>;

/** 混合解析的主流程：规则 → 大模型 → 手动补全 */
export async function parseText(text: string, today: string, fallback: Fallback | null): Promise<ParseOutcome> {
  const rules = parseByRules(text, today);
  const finish = (drafts: Draft[], parser: ParserName, message?: string): ParseOutcome => ({
    drafts, parser, message, confirm: confirmReasons(drafts, text, today, parser),
  });

  // 一个数字都没有，大模型也变不出金额，省一次调用
  if (rules.confident || !hasAnyNumber(text)) return finish(rules.drafts, "规则");

  let message = "这句话规则没把握，请核对后保存";
  if (fallback) {
    try {
      const result = await fallback(text, today);
      return finish(result.drafts, result.parser);
    } catch (error) {
      message = `${error instanceof Error ? error.message : "解析失败"}，请核对后手动保存`;
    }
  }
  const outcome = finish(rules.drafts, "规则", message);
  outcome.confirm = [...new Set([...outcome.confirm, ...rules.reasons])];
  return outcome;
}
