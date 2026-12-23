/** 日期都用 YYYY-MM-DD 字符串表示，计算时按 UTC 处理，避免时区把日期算错一天。 */

const DAY = 86400000;
const pad = (n: number) => String(n).padStart(2, "0");

export function toLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
}

/** 周一 = 1 … 周日 = 7 */
function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
}

const nearDay = (date: string, today: string): string | undefined => ["今天", "昨天", "前天"][daysBetween(date, today)];

/** “12月20日”，不是今年的带上年份 */
function monthDay(date: string, today: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${date.slice(0, 4) === today.slice(0, 4) ? "" : `${year}年`}${month}月${day}日`;
}

/** “昨天”“12月20日”，这些说法记账时也认得 */
export const dayName = (date: string, today: string) => nearDay(date, today) ?? monthDay(date, today);

/** 账单列表的标题：“昨天 12月22日 周二” */
export const dayTitle = (date: string, today: string) =>
  [nearDay(date, today), monthDay(date, today), `周${"一二三四五六日"[weekday(date) - 1]}`].filter(Boolean).join(" ");

const WEEK: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
const CN_NUM: Record<string, number> = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

export interface DateResult {
  /** 识别到的日期；没提到日期时为 null */
  date: string | null;
  /** 提到了时间，但规则定不下来（如“月初”“上周末”） */
  uncertain: boolean;
  /** 去掉日期词后的句子 */
  rest: string;
}

/** 看着像日期、其实不是，原样留在句子里 */
const NOT_A_DATE = "not-a-date";
type Rule = [RegExp, (m: RegExpMatchArray, today: string) => string | null];

function makeDate(year: number, month: number, day: number): string | null {
  const value = `${year}-${pad(month)}-${pad(day)}`;
  return isValidDate(value) ? value : null;
}

// “昨天早餐”里的“早”属于“早餐”，不能当时间去掉；“昨晚点外卖”的“晚”才是时间
const EARLY_LATE = "早(?![餐饭点])|晚(?![餐饭])";
const PERIOD = `(?:早上|上午|中午(?![餐饭])|下午|晚上|夜里|${EARLY_LATE})?`;

const RULES: Rule[] = [
  [/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})[日号]?/, (m) => makeDate(+m[1], +m[2], +m[3])],
  [/(\d{1,2})月(\d{1,2})[日号]?/, (m, today) => {
    // 没写年份：默认今年；如果还没到，就是去年
    const year = +today.slice(0, 4);
    const thisYear = makeDate(year, +m[1], +m[2]);
    return thisYear && thisYear > today ? makeDate(year - 1, +m[1], +m[2]) : thisYear;
  }],
  // 12/20、12-20，要在句首或空格后面。不包括便利店“7-11”和“5-6块”“10-12点”这类范围
  [/(?<=^|[\s,，在])(?!7-11)(\d{1,2})[-/](\d{1,2})(?![\d.\-/]|\s*(?:块|元|毛|个|人|斤|折|杯|份|点|分|小时|天|岁|号|楼|层|路|样|次))/, (m, today) => {
    const thisYear = makeDate(+today.slice(0, 4), +m[1], +m[2]);
    return thisYear && thisYear > today ? makeDate(+today.slice(0, 4) - 1, +m[1], +m[2]) : thisYear;
  }],
  // 句首的“12.20 买衣服 300”：后面还有别的数字才当日期，而且只认最近一个月，免得把价钱当日期
  [/^\s*(\d{1,2})\.(\d{2})(?=\s*[^\d\s.块元毛])(?=.*\d)/, (m, today) => {
    const near = [0, 1].map((ago) => makeDate(+today.slice(0, 4) - ago, +m[1], +m[2])).find((d) => d && d <= today && daysBetween(d, today) <= 31);
    return near ?? NOT_A_DATE;
  }],
  [/上个?月(\d{1,2})[日号]/, (m, today) => {
    const [y, mo] = today.split("-").map(Number);
    return mo === 1 ? makeDate(y - 1, 12, +m[1]) : makeDate(y, mo - 1, +m[1]);
  }],
  [/(?<![\d个])(\d{1,2})(?:日(?!用)|号(?!线|楼))/, (m, today) => {
    const [y, mo] = today.split("-").map(Number);
    const current = makeDate(y, mo, +m[1]);
    if (current && current <= today) return current;
    return mo === 1 ? makeDate(y - 1, 12, +m[1]) : makeDate(y, mo - 1, +m[1]);
  }],
  [new RegExp(`大前天${PERIOD}`), (_, today) => addDays(today, -3)],
  [new RegExp(`前[天日]${PERIOD}|前(?:${EARLY_LATE}|(?=晚[餐饭]))`), (_, today) => addDays(today, -2)],
  [new RegExp(`昨[天日]${PERIOD}|昨(?:${EARLY_LATE}|(?=[早晚][餐饭点]))`), (_, today) => addDays(today, -1)],
  [new RegExp(`今[天日]${PERIOD}|今(?:${EARLY_LATE}|(?=[早晚][餐饭点]))|刚刚|刚才`), (_, today) => today],
  [/(\d{1,2}|[一两二三四五六七八九十])天前/, (m, today) => addDays(today, -(CN_NUM[m[1]] ?? +m[1]))],
  [/(\d{1,2}|[一两二三四五六七八九十])个?(?:周|星期|礼拜)(?:以?前)/, (m, today) => addDays(today, -7 * (CN_NUM[m[1]] ?? +m[1]))],
  [/上(?:个)?(?:周|星期|礼拜)([一二三四五六日天])/, (m, today) =>
    addDays(today, -weekday(today) - 7 + WEEK[m[1]])],
  [/[本这](?:个)?(?:周|星期|礼拜)([一二三四五六日天])/, (m, today) =>
    addDays(today, -weekday(today) + WEEK[m[1]])],
  // 只说“周五”：取最近一个已经过去（含今天）的周五
  [/(?<!下|上|下个)(?:周|星期|礼拜)([一二三四五六日天])/, (m, today) =>
    addDays(today, -((weekday(today) - WEEK[m[1]] + 7) % 7))],
];

const VAGUE = /个半?月前|半个?月前|明天|后天|明晚|下周|下个?月|上周|上星期|上礼拜|上个?月|月初|月底|周末|前[两几些]天|这[两几]天|那天|去年|前年|前阵子|国庆|中秋|春节|元旦/;

export function extractDate(text: string, today: string): DateResult {
  let rest = text;
  let date: string | null = null;
  let invalid = false;
  for (const [pattern, resolve] of RULES) {
    const match = rest.match(pattern);
    if (!match) continue;
    const value = resolve(match, today);
    if (value === NOT_A_DATE) continue;
    rest = rest.replace(match[0], " ");
    if (!value || (date && date !== value)) invalid = true; // 不存在的日期，或一句里有两个日期
    date ??= value;
  }
  return { date, uncertain: invalid || VAGUE.test(rest) || (date !== null && date > today), rest };
}
