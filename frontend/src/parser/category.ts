import type { Category, TxType } from "../types";
import { ENDINGS, STRONG, WEAK, type Words } from "./words";

/** “打车去医院”“在酒店吃饭”里的地点，只说明在哪，不说明钱花在什么上 */
const PLACE =
  /(?:去|到|回|在|从)了?[^\s,，]{0,6}?(?:医院|诊所|药店|酒店|宾馆|民宿|商场|学校|公司|机场|火车站|高铁站|地铁站|公园|景区|景点|动物园|书店|电影院|影院|网吧|酒吧|KTV|饭店|餐厅|食堂)/gi;

function match(text: string, table: Words): Category[] {
  const hits: { category: Category; start: number; end: number }[] = [];
  for (const [category, words] of Object.entries(table)) {
    for (const word of words) {
      const start = typeof word === "string" ? text.toLowerCase().indexOf(word.toLowerCase()) : text.search(word);
      const length = typeof word === "string" ? word.length : text.match(word)?.[0].length ?? 0;
      if (start >= 0) hits.push({ category: category as Category, start, end: start + length });
    }
  }
  // “视频会员”里如果还命中了更短的词，以长的为准
  const kept = hits.filter((a) => !hits.some((b) =>
    b !== a && b.start <= a.start && b.end >= a.end && b.end - b.start > a.end - a.start));
  return [...new Set(kept.map((hit) => hit.category))];
}

/** 返回命中的分类。正好一个才算明确，多个说明有歧义。依次看：明确的词、词尾、弱线索 */
export function matchCategories(text: string): Category[] {
  const strong = match(text, STRONG);
  if (strong.length > 1) {
    const withoutPlace = match(text.replace(PLACE, " "), STRONG);
    if (withoutPlace.length === 1) return withoutPlace;
  }
  if (strong.length) return strong;
  const endings = match(text, ENDINGS);
  return endings.length ? endings : match(text, WEAK);
}

const INCOME = /还我|给我\s*$|利息|收益|返现|捡到|中奖|退款|退货|抢红包|提成|稿费|卖二手|卖闲置|卖旧|卖废|工资|薪水|薪资|奖金|年终奖|收到|收入|进账|到账|赚了|赚到|卖了|卖掉|领了|抢到|给我.{0,4}红包/;
const PAY_OUT = /(?<!给我)(?:发了?红包|包了?红包)|红包发[了出]|给(?!我).{0,6}红包|送/;

/** 返回收支方向；说不清时为 null（例如只说“红包 200”） */
export function detectType(text: string, category: Category | null): TxType | null {
  const income = INCOME.test(text);
  const payOut = PAY_OUT.test(text);
  if (income && payOut) return null;
  if (income) return "收入";
  if (category === "人情" && text.includes("红包") && !payOut) return null;
  return "支出";
}
