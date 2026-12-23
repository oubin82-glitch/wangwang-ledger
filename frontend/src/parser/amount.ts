/** 从中文句子里找出金额。支持 35、1,200、1.2万、35块5、三十五块五、两百五、5毛。 */

const DIGITS: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};
const UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };

/** 中文数字转数值，支持口语省略：两百五 = 250，一千二 = 1200 */
export function chineseToNumber(text: string): number | null {
  if (!/^[零〇一二两三四五六七八九十百千万]+$/.test(text)) return null;

  const wan = text.indexOf("万");
  if (wan >= 0) {
    const head = chineseToNumber(text.slice(0, wan));
    const tailText = text.slice(wan + 1);
    if (head === null) return null;
    if (!tailText) return head * 10000;
    if (tailText.length === 1 && tailText in DIGITS) return head * 10000 + DIGITS[tailText] * 1000;
    const tail = chineseToNumber(tailText);
    return tail === null ? null : head * 10000 + tail;
  }

  let total = 0;
  let digit: number | null = null;
  let lastUnit = 0;
  let afterZero = false;
  for (const ch of text) {
    if (ch in UNITS) {
      total += (digit ?? 1) * UNITS[ch];
      lastUnit = UNITS[ch];
      digit = null;
      afterZero = false;
    } else {
      if (digit !== null && digit !== 0) return null; // “三五”这种不是规范数字
      digit = DIGITS[ch];
      if (digit === 0) afterZero = true;
    }
  }
  if (digit !== null) {
    const isShorthand = lastUnit >= 100 && !afterZero;
    total += isShorthand ? digit * (lastUnit / 10) : digit;
  }
  return total;
}

function chineseDecimal(text: string): number | null {
  const [whole, digits] = text.split("点");
  const base = chineseToNumber(whole);
  if (base === null || !digits) return base;
  return Number(`${base}.${[...digits].map((d) => DIGITS[d]).join("")}`);
}

export interface AmountMatch {
  cents: number;
  start: number;
  end: number;
}

// 数字后面跟这些字，说明它是数量、时间或编号，不是钱。
// 括号里是例外：“午饭20晚饭30”的“晚”属于“晚饭”，不能当成“20 晚”，否则会漏记一笔
const COUNTER =
  "个|人(?!情)|位|杯(?!子)|瓶|碗|份(?!子)|盒(?!饭)|包(?!子|邮)|袋|件|条|双|本(?!子)|张|台(?!球)|部|支(?!付)|只|套|斤|公斤|千克|克|升|公里|里|米(?![饭粉线])|次|趟|回(?!家)|天(?!猫|然气)|周(?!边)|" +
  "小时|分钟|点(?!外卖|餐|心|了|菜)|号|月(?!饼)|日(?!用)|年(?!货|终)|路(?!费|边)|线|楼|层|岁|折|倍|排(?!骨)|集|节|顿|串(?!串)|根|颗|辆|把|幅|股(?![票份市东权])|晚(?![饭餐]|上[吃喝和跟去在看打买])|%";

const ARABIC = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
/** “1 万”中间可以有空格；“20 千层饼”“30 万宝路”不是 */
const SCALED = "[千百]?万|[千百kKwW]|\\s+(?:[kKwW](?![A-Za-z])|[千百]?万(?![能年圣达科宝里家象用事人豪代福寿州国])|千(?![层张岛克米瓦卡里纸叶页斤禾金])|百(?![香货合事度果里天日搭洁岁家叶威草利世褶]))";
/** “2万5”是 25000，“3千2百”是 3200。“1万 5号发”不是 */
const PART = `\\s*(?<part>\\d)(?:\\s*(?<partScale>[千百])|(?![\\d.万千百]|\\s*(?:${COUNTER}|[块元圆毛角])))`;
/** “八点五元”是 8.5 元；后面没有钱的单位就是钟点 */
const CHINESE = "[零〇一二两三四五六七八九十百千万]+(?:点[零〇一二两三四五六七八九]{1,2}(?=\\s*[块元]))?";

const AMOUNT_RE = new RegExp(
  String.raw`(?<sign>[¥￥]\s*)?(?:(?<arabic>${ARABIC})(?:(?<scale>${SCALED})(?:${PART})?)?|(?<chinese>${CHINESE}))` +
    String.raw`\s*(?:(?<jiao>毛|角)钱?|(?<yuan>块钱|块|元|圆|RMB|rmb)(?:(?<tail>\d{1,2}|[一二两三四五六七八九半])(?:毛|角)?(?!\d|\s*(?:${COUNTER})))?)?`,
  "g",
);

const SCALE: Record<string, number> = { 千万: 1e7, 百万: 1e6, 万: 10000, w: 10000, W: 10000, 千: 1000, k: 1000, K: 1000, 百: 100 };

function scaled(base: number, { scale, part, partScale }: Record<string, string | undefined>): number {
  const unit = scale ? SCALE[scale.trim()] : 1;
  return base * unit + (part ? Number(part) * (partScale ? SCALE[partScale] : unit / 10) : 0);
}

function tailToYuan(tail: string | undefined): number {
  if (!tail) return 0;
  if (tail === "半") return 0.5;
  if (/^\d\d$/.test(tail)) return Number(tail) / 100; // 12块50
  return (/\d/.test(tail) ? Number(tail) : DIGITS[tail]) / 10; // 35块5
}

export function findAmounts(text: string): AmountMatch[] {
  const found: AmountMatch[] = [];
  for (const match of text.matchAll(AMOUNT_RE)) {
    const g = match.groups!;
    const start = match.index;
    const end = start + match[0].trimEnd().length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const hasMoneyUnit = Boolean(g.sign || g.yuan || g.jiao);

    if (!hasMoneyUnit) {
      if (new RegExp(`^\\s*(?:${COUNTER})`).test(after)) continue;
      if (/第$/.test(before)) continue;
      if (/\d-$/.test(before) || /^-\d/.test(after)) continue; // 7-11
      if (g.arabic) {
        // iPhone15、A4 这类型号不算；“AA80”要算
        if (/[A-Za-z]$/.test(before) && !/AA$/i.test(before)) continue;
        if (/^[A-Za-z]/.test(after)) continue;
      } else {
        // 没带单位的中文数字容易误判（一起、双十一），只接受句尾的“午饭十五”
        if (!/[十百千万]/.test(g.chinese) || g.chinese.length < 2) continue;
        if (!/^\s*(?:$|[，,。；;、])/.test(after) || /双$/.test(before)) continue;
      }
    }

    const base = g.arabic
      ? scaled(Number(g.arabic.replaceAll(",", "")), g)
      : chineseDecimal(g.chinese);
    if (base === null || !Number.isFinite(base)) continue;

    const yuan = g.jiao ? base / 10 : base + tailToYuan(g.tail);
    found.push({ cents: Math.round(yuan * 100), start, end });
  }
  return found;
}

/** 句子里有没有任何数字。没有就不可能有金额，也就不必调用大模型。 */
export function hasAnyNumber(text: string): boolean {
  return /[\d零〇一二两三四五六七八九十百千万半俩仨]/.test(text);
}
