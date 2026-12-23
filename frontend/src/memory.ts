/** 分类记忆：用户改过一次分类，以后相同的商户或说法自动用新分类。 */
import { isCategory, type Category, type Draft, type Entry, type TxType } from "./types";

export interface CategoryRule {
  keyword: string;
  /** 收入和支出分开记，同一商户的退款不会套用消费的分类 */
  type: TxType;
  category: Category;
  updatedAt: number;
  /** 存钱、还信用卡默认不计入收支；用户选过要计入的，以后都计入 */
  counted?: boolean;
}

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/** 去掉“中午吃”“买了包”这类开头，只留下真正有用的词：“中午吃麻辣烫” → “麻辣烫” */
export function toKeyword(text: string): string {
  let word = normalize(text);
  for (let before = ""; before !== word;) {
    before = word;
    word = word
      // “公司楼下买钵钵鸡”只留后半句。“给妈妈买衣服”不动：很可能是因为给谁买才改的分类
      .replace(/^(?:公司|单位|学校|小区|家)?(?:楼下|门口|附近|路边|旁边)\s*(?=(?:买|吃|喝|点).{2})/, "")
      .replace(/^(?:今天|昨天|昨晚|前天|早上|上午|中午|下午|晚上|今晚|刚才|刚刚|刚|又|去|在)\s*(?=.{2})/, "")
      .replace(/^(?:买|吃|喝|点)了?(?:[一两二三几\d]*[包个杯份瓶条张件双斤盒袋本碗](?!子))?\s*(?=.{2})/, "");
  }
  return word;
}

/** 记住一条规则；相同关键词以最新的为准。关键词太短容易误伤，不记。没说 counted 就沿用上次的 */
export function learn(
  rules: CategoryRule[], text: string, type: TxType, category: Category, now: number, counted?: boolean,
): { rules: CategoryRule[]; keyword: string } | null {
  const keyword = toKeyword(text);
  if (keyword.length < 2) return null;
  const counts = counted ?? rules.find((r) => r.keyword === keyword && r.type === type)?.counted;
  const rule: CategoryRule = { keyword, type, category, updatedAt: now, ...(counts && { counted: true }) };
  return { rules: [rule, ...forget(rules, rule)], keyword };
}

export function forget(rules: CategoryRule[], target: Pick<CategoryRule, "keyword" | "type">): CategoryRule[] {
  return rules.filter((r) => r.keyword !== target.keyword || r.type !== target.type);
}

/** 找出适用的规则：关键词越长越具体，优先使用 */
export function findRule(rules: CategoryRule[], text: string, type: TxType): CategoryRule | null {
  const target = normalize(text);
  let best: CategoryRule | null = null;
  for (const rule of rules) {
    if (rule.type === type && target.includes(rule.keyword) && rule.keyword.length > (best?.keyword.length ?? 0)) best = rule;
  }
  return best;
}

export const recall = (rules: CategoryRule[], text: string, type: TxType) => findRule(rules, text, type)?.category ?? null;

/** 对解析结果套用记忆。只有一笔时连原文一起看，因为大模型可能会改写备注。 */
export function applyMemory(drafts: Draft[], rules: CategoryRule[], rawText: string): Draft[] {
  return drafts.map((d) => {
    const text = drafts.length === 1 ? `${d.note} ${rawText}` : d.note;
    const rule = findRule(rules, text, d.type);
    return rule ? { ...d, category: rule.category, ...(d.counted === false && rule.counted && { counted: true }) } : d;
  });
}

/** 导入的账单按商户记，其余按备注记 */
export const memoryText = (entry: Pick<Entry, "merchant" | "note">) => entry.merchant || entry.note;

/** 改了一笔之后，还有哪些账单是同样的情况：同关键词、同方向，改掉的那一项原来也一样 */
export function similarEntries(entries: Entry[], edited: Entry, before: Entry, keyword: string): Entry[] {
  const same = (e: Entry, key: "category" | "counted") => edited[key] === before[key] || e[key] === before[key];
  return entries.filter((e) => e.id !== edited.id && e.type === edited.type && same(e, "category") && same(e, "counted") &&
    normalize(`${e.merchant ?? ""} ${e.note}`).includes(keyword));
}

export function isRule(value: unknown): value is CategoryRule {
  const r = value as CategoryRule;
  return Boolean(r && typeof r === "object" && typeof r.keyword === "string" && r.keyword.length >= 2 &&
    (r.type === "支出" || r.type === "收入") && isCategory(r.category) && Number.isFinite(r.updatedAt) &&
    (r.counted === undefined || typeof r.counted === "boolean"));
}

/** 恢复备份时合并，同一关键词以最后修改的为准 */
export function mergeRules(existing: CategoryRule[], incoming: CategoryRule[]): CategoryRule[] {
  return [...existing, ...incoming]
    .sort((a, b) => a.updatedAt - b.updatedAt)
    .reduce<CategoryRule[]>((all, rule) => [rule, ...forget(all, rule)], []);
}
