import { applyMemory, toKeyword, type CategoryRule } from "../memory";
import type { Draft, ParserName, TxType } from "../types";
import { hasAnyNumber } from "./amount";
import { confirmReasons } from "./confirm";
import { parseByRules, type RuleResult } from "./rules";
import { isMove } from "./transfer";

export interface ParseOutcome {
  drafts: Draft[];
  parser: ParserName;
  /** 需要用户确认的原因；为空就直接入库 */
  confirm: string[];
  /** 给用户看的提示，例如模型不可用 */
  message?: string;
}

const CATEGORY_REASONS = ["分类不明确", "没有识别出分类", "同时像几种分类"];
const UNCLEAR_TYPE = "分不清收入还是支出";

/** 金额、日期都清楚，只差分类：这时让用户点一下图标就行，不用填整张表 */
export const onlyNeedsCategory = ({ drafts, confirm }: ParseOutcome) =>
  drafts.length > 0 && confirm.length > 0 && confirm.every((reason) => CATEGORY_REASONS.includes(reason));

/** 规则没把握时调用的下一级解析：真实模式是大模型，演示模式是预设结果 */
export type Fallback = (text: string, today: string) => Promise<{ drafts: Draft[]; parser: ParserName }>;

/** 收支分不清，或者猜的和上次选的不一样：按上次选的填好，不用每次重选，但仍要确认 */
function applyLastType({ drafts, reasons }: RuleResult, memory: CategoryRule[], text: string): Draft[] {
  const [draft] = drafts;
  if (drafts.length !== 1 || draft.category) return drafts;
  const type: TxType = draft.type === "支出" ? "收入" : "支出";
  const unclear = reasons.includes(UNCLEAR_TYPE);
  if (!unclear && !memory.some((rule) => rule.type === type && rule.keyword === toKeyword(draft.note))) return drafts;
  const last = applyMemory([{ ...draft, type }], memory, text);
  if (!last[0].category) return drafts;
  if (!unclear) reasons.push(UNCLEAR_TYPE);
  return last;
}

/** 大模型不知道存钱、还信用卡这类不计入收支，用本地规则补上 */
const markMoves = (drafts: Draft[]) => drafts.map((d) => (isMove(d.note) ? { ...d, counted: false } : d));

/** 混合解析的主流程：规则（加上分类记忆）→ 大模型 → 手动补全 */
export async function parseText(
  text: string, today: string, fallback: Fallback | null, memory: CategoryRule[] = [],
): Promise<ParseOutcome> {
  const rules = parseByRules(text, today);
  rules.drafts = applyMemory(rules.drafts, memory, text);
  rules.drafts = applyLastType(rules, memory, text);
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
      return finish(applyMemory(markMoves(result.drafts), memory, text), result.parser);
    } catch (error) {
      message = `${error instanceof Error ? error.message : "解析失败"}，请核对后手动保存`;
    }
  }
  const outcome = finish(rules.drafts, "规则", message);
  outcome.confirm = [...new Set([...outcome.confirm, ...rules.reasons])];
  return outcome;
}
