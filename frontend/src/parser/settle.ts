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

const yuan = (value: number) => `${Math.round(value * 100) / 100}元`;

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
