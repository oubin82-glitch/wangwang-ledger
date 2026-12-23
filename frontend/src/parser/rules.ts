import type { Draft } from "../types";
import { findAmounts } from "./amount";
import { matchCategories } from "./category";
import { extractDate } from "./date";
import { detectType, incomeCategories } from "./flow";
import { multiply, settle } from "./settle";
import { BILL_MONTH, moved, withoutMoves } from "./transfer";

export interface RuleResult {
  drafts: Draft[];
  /** true 表示规则有把握，不需要再问大模型 */
  confident: boolean;
  /** 没把握的原因，便于调试和讲解 */
  reasons: string[];
}

/** 出现这些说法时，句子里的数字不一定就是“我花的钱”，规则不逞强 */
const COMPLEX =
  /还我|总共|一共|总计|合计|均摊|平摊|平分|人均|每人|一人|各付|退款|退了|退回|退给|报销|借|还款|还钱|还了|押金|打折|优惠|原价|找零|代付|垫付|帮.{0,6}(?:付|买|带)|不是|没买|取消|转账|转给|预算|打算|想[买吃喝去]|如果|多少|一半|打.{1,3}折|找[回了零]\s*\d/;
/** “八点五元”可能是 8.5 元，也可能是八点钟花了 5 元 */
const CLOCK_OR_MONEY = /[一二两三四五六七八九十]点[一二两三四五六七八九]\s*[块元]/;
/** “每天 15”“各 4 块”：总共多少要看有几天、几份 */
const REPEATED = /(?:每(?:天|日|晚|次|趟|顿)|各)\s*(?:花了?|用了?)?\s*\d/;
const PEOPLE = /(?:\d+|[一二两三四五六七八九十]+)\s*个?人|[俩仨]/;

/** 按标点断句，但不切开 1,200 里的逗号 */
function splitClauses(text: string): string[] {
  return text
    .split(/(?<!\d)[,，]|[,，](?!\d{3}(?!\d))|[。；;、\n]|然后|还有/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** 没有金额的分句并到有金额的那句：“昨天和同事吃饭，AA 80” */
function mergeClauses(clauses: string[]): { parts: string[]; leftover: string } {
  const parts: string[] = [];
  let pending = "";
  for (const clause of clauses) {
    const joined = pending ? `${pending} ${clause}` : clause;
    if (findAmounts(extractDate(joined, "2000-01-01").rest).length) {
      parts.push(joined);
      pending = "";
    } else {
      pending = joined;
    }
  }
  // “花了35，午饭”：先说钱、后说事
  if (pending && parts.length && !matchCategories(parts.at(-1)!).length) {
    parts[parts.length - 1] += ` ${pending}`;
    pending = "";
  }
  return { parts, leftover: pending };
}

/** “早餐8块打车25”没有标点时，在每个金额后面切开 */
function splitByAmount(part: string): string[] {
  const amounts = findAmounts(part);
  if (amounts.length <= 1) return [part];
  const pieces: string[] = [];
  let from = 0;
  // “花了50块买菜和30块打车”：钱在前、事在后，要在每个金额前面切开
  const lead = part.slice(0, amounts[0].start).replace(/花了?|用了?|付了?|[我了]/g, "").trim();
  if (!lead && part.slice(amounts.at(-1)!.end).trim()) {
    return amounts.map((amount, i) => part.slice(amount.start, amounts[i + 1]?.start).replace(/\s*(?:和|跟|还有|，|,)\s*$/, "").trim());
  }
  for (const amount of amounts) {
    pieces.push(part.slice(from, amount.end).trim());
    from = amount.end;
  }
  const tail = part.slice(from).trim();
  if (tail) pieces[pieces.length - 1] += ` ${tail}`;
  return pieces;
}

function cleanNote(text: string): string {
  return text
    .replace(/花了|用了|花费|付了|^给了|\bAA\b|AA制?/gi, " ")
    .replace(/(?:早上|上午|中午|下午|晚上)?\d{1,2}点(?:半|钟|\d{1,2}分?)?(?!外卖|餐|心|菜)/g, " ") // “11点打车”只留“打车”
    .replace(/[，,。；;、：:/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^的\s*(?=.)/, ""); // “35的洗发水”只留“洗发水”
}

export function parseByRules(text: string, today: string): RuleResult {
  const reasons = new Set<string>();
  const drafts: Draft[] = [];

  if (/AA/i.test(text) && PEOPLE.test(text)) reasons.add("AA 且提到人数，可能需要做除法");

  if (CLOCK_OR_MONEY.test(text)) reasons.add("分不清是几点还是几块几");
  if (REPEATED.test(text)) reasons.add("提到了每次多少，可能要乘以次数");
  const total = multiply(text);
  if (total) reasons.add(total.how);

  const { parts, leftover } = mergeClauses(splitClauses(settle(total?.text ?? text)));
  if (leftover) {
    if (parts.length) reasons.add("有一部分内容没找到金额");
    else parts.push(leftover);
  }

  let carriedDate: string | null = null; // “昨天早餐 8 块，打车 25”两笔都算昨天
  for (const part of parts) {
    const { date, uncertain, rest } = extractDate(part.replace(BILL_MONTH, ""), today);
    if (uncertain) reasons.add("日期不明确");
    carriedDate = date ?? carriedDate;

    for (const piece of splitByAmount(rest)) {
      const amounts = findAmounts(piece);
      const amount = amounts.length === 1 ? amounts[0] : null;
      const words = amount ? `${piece.slice(0, amount.start)} ${piece.slice(amount.end)}` : piece;
      const matched = matchCategories(words);
      const note = cleanNote(words);
      const move = amount ? moved(piece.slice(0, amount.start), piece.slice(amount.end)) : moved(piece);
      if (move) {
        if (!amount) reasons.add("没找到金额");
        drafts.push({
          amountCents: amount?.cents ?? null, type: move, category: "其他", date: carriedDate ?? today,
          note: note.replace(/^([存取提])了?\s*(钱|现金)?$/, (_, verb, what = "钱") => verb + what), counted: false,
        });
        continue;
      }

      const type = detectType(words, matched);
      const found = type === "收入" ? incomeCategories(words, matched) : matched;
      // “工资”这一类说的是收入；“给保姆发工资”花在哪一类，让用户选
      const categories = type === "支出" ? found.filter((c) => c !== "工资") : found;
      const category = categories.length === 1 ? categories[0] : null;

      if (!amount) reasons.add("没找到金额");
      if (categories.length === 0) reasons.add("没有识别出分类");
      if (categories.length > 1) reasons.add("同时像几种分类");
      if (type === null) reasons.add("分不清收入还是支出");

      // 既没有金额也不像消费，就当作无关内容，不产生草稿
      if (!amount && found.length === 0) continue;
      drafts.push({
        amountCents: amount?.cents ?? null,
        type: type ?? "支出",
        category,
        date: carriedDate ?? today,
        note,
      });
    }
  }

  if (COMPLEX.test(withoutMoves(text, drafts))) reasons.add("包含均摊、退款等复杂说法");
  if (!drafts.length) reasons.add("看起来不是一笔账");
  return { drafts, confident: reasons.size === 0, reasons: [...reasons] };
}
