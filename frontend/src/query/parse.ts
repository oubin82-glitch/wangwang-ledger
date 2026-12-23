/** 把“上个月吃饭花了多少”变成查询条件。这里只理解问题，不算钱。 */
import { toKeyword } from "../memory";
import { chineseToNumber, findAmounts } from "../parser/amount";
import { matchCategories } from "../parser/category";
import { extractDate } from "../parser/date";
import { moved } from "../parser/transfer";
import type { Category, Entry, TxType } from "../types";

export type Metric = "最近一次" | "合计" | "笔数" | "日均" | "最大一笔" | "明细" | "分类排行" | "结余";
export type Period = "未提到" | "今天" | "昨天" | "本周" | "上周" | "本月" | "上月" | "今年" | "去年" | "近几天" | "指定日期" | "全部";

export interface Query {
  metric: Metric;
  type: TxType;
  category: Category | null;
  keyword: string | null;
  /** 只记说法，具体是哪几天由程序算，不让大模型算日期 */
  period: Period;
  days: number | null;
  from: string | null;
  to: string | null;
  minCents: number | null;
  maxCents: number | null;
  /** “超过 100”不含 100，“100 以上”含 100 */
  minExclusive: boolean;
  maxExclusive: boolean;
  /** 问的是存钱、还信用卡这类不计入收支的账 */
  aside?: boolean;
}

export const EMPTY_QUERY: Query = {
  metric: "合计", type: "支出", category: null, keyword: null, period: "未提到", days: null, from: null, to: null,
  minCents: null, maxCents: null, minExclusive: false, maxExclusive: false,
};

const ASK = /多少(?!有点)|几笔|几次|哪些|哪几|哪里|哪[一个]?类|[花用][在到]哪|(?:超过|大于|低于|小于|以上|以下).*最[贵大多高]|什么时候/;
const ASK_WITHOUT_AMOUNT = /结余|明细|日均|平均每|排行|占比|最[贵大多高]|买了(?:什么|啥)|账单$|^(?:帮我|给我)?(?:看看|查(?:一下|询|查|下)|统计(?!学))/;

/** 分清是在提问还是在记账。“查血 80”“统计学教材 45”是记账。 */
export function looksLikeQuestion(text: string): boolean {
  return ASK.test(text) || (ASK_WITHOUT_AMOUNT.test(text) && !findAmounts(text).length);
}

/** 这些说法涉及比较、排除或多个条件，规则不逞强 */
const COMPLEX = /不算|不含|不包括|除了|除去|比|还是|或|和|跟|以及|分别|为什么|怎么|上上|前年|周末|月初|月底|[到至~].*[日号]/;

const CATEGORY_WORDS: Record<string, Category> = {
  餐饮: "餐饮", 吃饭: "餐饮", 吃喝: "餐饮", 吃: "餐饮", 伙食: "餐饮", 交通: "交通", 出行: "交通", 车费: "交通",
  购物: "购物", 买东西: "购物", 居住: "居住", 娱乐: "娱乐", 玩: "娱乐", 医疗: "医疗", 看病: "医疗",
  学习: "学习", 人情: "人情", 工资: "工资", 其他: "其他",
};

const NUM = "(\\d{1,3}|[一两二三四五六七八九十]+)";
const PERIODS: [RegExp, (m: RegExpMatchArray) => Partial<Query>][] = [
  [new RegExp(`(?:最近|近|过去)${NUM}[天日]`), (m) => ({ period: "近几天", days: toNumber(m[1]) })],
  [new RegExp(`(?:最近|近|过去)${NUM}个?(?:周|星期|礼拜)`), (m) => ({ period: "近几天", days: toNumber(m[1]) * 7 })],
  [new RegExp(`(?:最近|近|过去)${NUM}个?月`), (m) => ({ period: "近几天", days: toNumber(m[1]) * 30 })],
  [/最近/, () => ({ period: "近几天", days: 30 })],
  [/[本这]个?(?:周|星期|礼拜)/, () => ({ period: "本周" })],
  [/上个?(?:周|星期|礼拜)/, () => ({ period: "上周" })],
  [/[本这当]个?月/, () => ({ period: "本月" })],
  [/上个?月/, () => ({ period: "上月" })],
  [/今年/, () => ({ period: "今年" })],
  [/去年/, () => ({ period: "去年" })],
  [/全部|所有|到(?:现在|目前)为止/, () => ({ period: "全部" })],
];

const METRICS: [RegExp, Metric][] = [
  [/结余|还?剩下?了?|[存攒]下?了?(?=多少)/, "结余"],
  [/上一?次|(?:是|在)?什么时候/, "最近一次"],
  [/[花用]?[得的]?最多的?是?哪[一个]?[类种]|(?:钱)?(?:都|主要)?[花用][在到]了?(?:哪里?|什么(?:地方|上面?)?)去?了?|(?:哪|什么)[个些种类]?(?:分类|类别|方面)?[花用]?[得的]?钱?最多|分类(?:占比|排行)|各个?分类/, "分类排行"],
  [/[花用]?[得的]?最[贵大多高]的?(?:[一那]?[笔次单顿个])?/, "最大一笔"],
  [/平均(?:每天|每日|一天)|每天平均|日均/, "日均"],
  [/[几][笔次回]|多少[笔次回]/, "笔数"],
  [/(?:买了?)?(?:哪些|哪几[笔次])(?:东西|账单)?|[买花]了(?:什么|啥)|明细|列出来?/, "明细"],
];

/** 句子两头没有含义的字，去掉后剩下的才是要查的内容 */
const FILLER_HEAD = /^(?:钱|帮我|给我|请|查一下|查询|查查|查下|统计|看看|我|一共|总共|总计|合计|共|在|的|了|是|有|都|里|账单|消费)+/;
const FILLER_TAIL = /(?:一共|总共|总计|合计|多少|是|什么|钱|了|的|有|在|里|上|共|都|呢|吗|啊|账单|方面|类|得|平均|元|块|笔)+$/;

/** “还信用卡”“信用卡还款”是一回事，按这几个词找 */
const MOVE_CORE = /信用卡|花呗|白条|分付|月付|理财|基金|股票|炒股|国债|债券|余额宝|零钱通|提现|[存攒取]/;

/** “信用卡还了多少”“取了多少钱”“今年买了多少基金”。账本里真有这样的账才算，不然“存了多少”问的是结余 */
function askedMove(rest: string, entries: Entry[]): Partial<Query> | null {
  const asked = rest.replace(/多少|几?[次笔]|上一?|是?什么时候|一共|总共|最[多大高]的?|[几一的是呢吗\s]/g, "");
  const type = moved(asked);
  const keyword = asked.match(MOVE_CORE)?.[0];
  if (!type || !keyword || !entries.some((e) => !e.counted && e.type === type && matchesKeyword(e, keyword))) return null;
  return { type, keyword, aside: true };
}

const toNumber = (text: string) => (/^\d+$/.test(text) ? Number(text) : chineseToNumber(text) ?? 0);
const pad = (n: number) => String(n).padStart(2, "0");

/** “11 月”指最近一个已经到来的 11 月；“去年 11 月”按年份算 */
function monthRange(month: number, yearWord: string | undefined, today: string): Partial<Query> | null {
  if (month < 1 || month > 12) return null;
  let year = Number(today.slice(0, 4));
  if (yearWord === "去年" || (!yearWord && `${year}-${pad(month)}` > today.slice(0, 7))) year -= 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { period: "指定日期", from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(last)}` };
}

export interface QueryParse {
  query: Query;
  confident: boolean;
}

export function parseQueryByRules(text: string, today: string, entries: Entry[]): QueryParse {
  const query: Query = { ...EMPTY_QUERY };
  let rest = text.replace(/[？?，,。！!“”"：:]/g, " ").replace(/最近的?一次|最后一次/, "上次");
  // “12月1号到10号”
  const span = rest.match(/((?:\d{1,2}月)?\d{1,2}[日号])\s*[到至~-]\s*((?:(\d{1,2})月)?\d{1,2}[日号])/);
  if (span) rest = rest.replace(span[0], " ");
  let confident = !COMPLEX.test(rest);
  const take = (pattern: RegExp): RegExpMatchArray | null => {
    const match = rest.match(pattern);
    if (match) rest = rest.replace(match[0], " ");
    return match;
  };

  // 金额条件
  const cents = (value: string) => Math.round(Number(value) * 100);
  const over = take(/(超过|大于|高于|多于|不低于)\s*(\d+(?:\.\d+)?)\s*(?:元|块钱?)?/);
  const under = take(/(低于|小于|少于|不到|不超过)\s*(\d+(?:\.\d+)?)\s*(?:元|块钱?)?/);
  const from = over ? null : take(/(\d+(?:\.\d+)?)\s*(?:元|块钱?)?以上/);
  const upTo = under ? null : take(/(\d+(?:\.\d+)?)\s*(?:元|块钱?)?以[下内]/);
  if (over) Object.assign(query, { minCents: cents(over[2]), minExclusive: over[1] !== "不低于" });
  if (from) query.minCents = cents(from[1]);
  if (under) Object.assign(query, { maxCents: cents(under[2]), maxExclusive: under[1] !== "不超过" });
  if (upTo) query.maxCents = cents(upTo[1]);

  // 时间：先认“12 月”，再认具体某天，最后认“上个月”这类范围
  let periods = 0;
  if (span) {
    const monthOf = span[1].match(/^\d{1,2}月/)?.[0] ?? "";
    const first = extractDate(span[1], today).date;
    const last = extractDate(span[3] ? span[2] : monthOf + span[2], today).date;
    if (first && last && first <= last) Object.assign(query, { period: "指定日期", from: first, to: last });
    else confident = false;
    periods += 1;
  }
  const month = take(/(今年|去年)?的?(\d{1,2}|十[一二]?|[一二三四五六七八九])月(?:份|(?!\s*\d))/);
  if (month) {
    const range = monthRange(toNumber(month[2]), month[1], today);
    if (range) Object.assign(query, range); else confident = false;
    periods += 1;
  }
  const day = extractDate(rest, today);
  if (day.date) {
    if (day.uncertain) confident = false;
    Object.assign(query, { period: "指定日期", from: day.date, to: day.date });
    rest = day.rest;
    periods += 1;
  }
  for (const [pattern, toPeriod] of PERIODS) {
    const match = take(pattern);
    if (!match) continue;
    Object.assign(query, toPeriod(match));
    periods += 1;
  }
  if (periods > 1 || query.days === 0) confident = false;

  const move = askedMove(rest, entries);

  // 要算什么
  const metrics = METRICS.filter(([pattern]) => take(pattern));
  if (metrics[0]?.[1] === "最近一次") {
    take(/上一?次|(?:是|在)?什么时候/); // “上次…什么时候”两个词都要去掉
    if (periods === 0) query.period = "全部";
  }
  if (metrics.length) query.metric = metrics[0][1];
  if (metrics.length > 1) confident = false;
  if (move) return { query: { ...query, ...move, metric: query.metric === "结余" ? "合计" : query.metric }, confident };

  // 收入还是支出
  const income = take(/收入|进账|入账|赚了?|挣了?/);
  const expense = take(/支出|开销|花费|消费|[花用]在|花(?=了|掉|的|得|多少|\s|$)[了掉的得]?|用[了掉]/);
  if (income && expense) confident = false;
  if (income) query.type = "收入";

  // 剩下的内容：分类名，或备注、商户里的关键词
  for (const piece of rest.split(/\s+/)) {
    const word = piece.replace(FILLER_HEAD, "").replace(FILLER_TAIL, "").replace(/(?<=.{2})[喝吃买去坐交]$/, ""); // “奶茶喝了几次”
    if (!word) continue;
    const category = CATEGORY_WORDS[word];
    if (category && !query.category) {
      query.category = category;
      if (category === "工资" && !expense) query.type = "收入";
      continue;
    }
    let keyword = toKeyword(word);
    // 账单写的是“电影票”，问的是“看电影”：找不到时去掉开头的动词再找
    const bare = keyword.replace(/^[看坐打交充去做](?=.{2})/, "");
    if (bare !== keyword && !entries.some((e) => matchesKeyword(e, keyword)) && entries.some((e) => matchesKeyword(e, bare))) keyword = bare;
    // 账本里有，或是认识的消费词，才当关键词；否则说明没看懂
    const known = entries.some((e) => matchesKeyword(e, keyword)) || matchCategories(`买${keyword}`).length > 0;
    if (query.keyword || keyword.length < 2 || keyword.length > 10 || !known) confident = false;
    query.keyword ??= keyword;
  }
  return { query, confident };
}

/** 只查备注和商户名，不查原文：“早餐 8 块，打车 25”的原文同时挂在两笔账上，会重复算 */
export function matchesKeyword(entry: Entry, keyword: string): boolean {
  return `${entry.note} ${entry.merchant ?? ""}`.toLowerCase().includes(keyword.toLowerCase());
}

export type QueryFallback = (text: string, today: string) => Promise<Query>;

/** 规则有把握就直接用，否则请大模型转成查询条件 */
export async function understand(
  text: string, today: string, entries: Entry[], fallback: QueryFallback | null,
): Promise<{ query: Query; by: "规则" | "模型" }> {
  if (/预算/.test(text)) throw new Error("预算请看首页的“本月预算”，没有显示的话先到“设置”里填写");
  const { query, confident } = parseQueryByRules(text, today, entries);
  if (confident) return { query, by: "规则" };
  if (!fallback) throw new Error("没看懂这个问题。可以试试“上个月吃饭花了多少”“今年最贵的一笔”");
  return { query: await fallback(text, today), by: "模型" };
}
