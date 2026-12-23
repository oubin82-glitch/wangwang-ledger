import type { Category } from "../types";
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
