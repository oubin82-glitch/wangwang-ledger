/** 一句话里有好几个数字、但只付了一次钱：先换算成实际付的那个数 */

// 前面是字母的是型号，例如 iPhone15
const NUM = String.raw`(?<![\d.A-Za-z])(\d+(?:\.\d+)?)(?![\d.])`;
const UNIT = String.raw`\s*(?:块钱?|元)?`;
const AFTER = "(?:打完?折后?|折后|优惠后|优惠完|优惠了?以后|券后|用完?券后?|减完|到手|实付|实际付)(?:价|只要|只|花了?|是|了)*";

const FULL_CUT = new RegExp(String.raw`满\s*\d+${UNIT}\s*减\s*\d+${UNIT}`, "g");
const ORIGINAL = new RegExp(String.raw`原价\s*${NUM}${UNIT}(?:的)?[,，]?\s*(?=.*\d)`, "g");
const DISCOUNTED = new RegExp(String.raw`${NUM}${UNIT}\s*[,，]?\s*${AFTER}\s*(?=\d)`, "g");
const LEFTOVER = new RegExp(String.raw`${AFTER}\s*(?=\d)`, "g");
const CHANGE = new RegExp(String.raw`${NUM}${UNIT}([^\d]{0,8}?)找(?:回来?|了|零|给?我)+\s*${NUM}${UNIT}`);
const HALF = new RegExp(String.raw`${NUM}${UNIT}([,，]?\s*)(?:我们?)?(?:只)?(?:出|付|掏)了?一半`);

const MEASURE = "个杯份斤瓶张盒包件条只支袋本串碗";
/** “15 一杯”“15 块/杯”，或者“每杯 15” */
const UNIT_PRICE = new RegExp(`${NUM}${UNIT}\\s*[一每/]\\s*([${MEASURE}])|每\\s*([${MEASURE}])\\s*${NUM}${UNIT}`);
const COUNTS: Record<string, number> = { 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

const round = (value: number) => Math.round(value * 100) / 100;
const yuan = (value: number) => `${round(value)}元`;

/** “奶茶 15 一杯，买了两杯”：单价乘数量。没说数量时不换算 */
export function multiply(text: string): { text: string; how: string } | null {
  const match = text.match(UNIT_PRICE);
  if (!match) return null;
  const price = Number(match[1] ?? match[4]);
  const rest = text.replace(match[0], "\u0000");
  const count = rest.match(new RegExp(`(\\d+|[${Object.keys(COUNTS).join("")}])\\s*${match[2] ?? match[3]}`))?.[1];
  if (!count) return null;
  const n = COUNTS[count] ?? Number(count);
  return { text: rest.replace("\u0000", ` ${yuan(price * n)} `), how: `按 ${price} × ${n} = ${round(price * n)} 元算的` };
}

export function settle(text: string): string {
  return text
    .replace(FULL_CUT, " ")
    .replace(DISCOUNTED, " ")
    .replace(ORIGINAL, " ")
    .replace(LEFTOVER, " ")
    .replace(/原价\s*(?=\d)/g, " ")
    // 给了 50 找回 12，实际花了 38；找回的比给的多就是看错了，不换算
    .replace(CHANGE, (all, paid, between, back) => (Number(paid) > Number(back) ? `${yuan(paid - back)}${between}` : all))
    .replace(HALF, (_all, total, between) => `${yuan(total / 2)}${between}`);
}
