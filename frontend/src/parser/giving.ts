/** 有名字的钱（红包、份子钱、房租、工资……）是收还是支：先看谁给谁，没说的再看是什么钱 */
import type { Category, TxType } from "../types";
import { EVENT, KIDS, PERSON, who } from "./who";
import { ALLOWANCE } from "./words";

interface Money {
  name: RegExp;
  category?: Category;
  /** 没说谁给谁时，通常是收还是支；null 表示两种都可能 */
  usual: TxType | null;
  /** 写在前面就是替他们出的钱：“保姆工资”“孩子零花钱” */
  payee?: string;
}

const WORKERS = "保姆|阿姨|月嫂|护工|钟点工|小时工|临时工|工人|员工|店员|师傅|保洁|中介|经纪人";

const MONEY: Money[] = [
  { // “一个大红包”“生日红包”整个算一个词；“红包袋”“红包封面”是买的东西，不算
    name: /(?:[一两二三几]?个)?大?小?(?:新年|过年|春节|生日|结婚|新婚|满月)?(?:红包(?![袋壳皮]|封(?!了))|压岁钱)/,
    category: "人情", usual: null,
  },
  { name: /份子钱?|礼金|随礼/, category: "人情", usual: "支出" },
  { name: /收租(?!金)/, category: "居住", usual: "收入", payee: "房东" },
  { name: /房租|租金/, category: "居住", usual: "支出" },
  {
    name: new RegExp(`工资(?![卡条单])|薪[水资]|奖金|年终奖|全勤奖|绩效|提成|稿费|(?<![给付发])兼职|津贴|过节费|加班费|高温费|${ALLOWANCE.source}`),
    category: "工资", usual: "收入", payee: WORKERS,
  },
  {
    name: new RegExp("[奖助]学金|补[贴助]|奖励|外快|私活|佣金|分红|股息|返利|养老金|退休金|失业金|低保金?|慰问金|抚恤金|救济金|酬劳|报酬|劳务费|辛苦费|稿酬" +
      "|提取公积金|公积金提取|理赔款?|赔付款?|赔偿[款金]|补偿[款金]?|拆迁款|(?<=发了?)生活费"),
    usual: "收入", payee: WORKERS,
  },
  { name: /生活费|零[花用]钱/, category: "人情", usual: null, payee: KIDS },
];

const GIVE = "给发包送塞封转随付缴汇寄退还";
const GIVES = new RegExp(`[${GIVE}]|交(?!通)|打(?=[来给钱◆]|[了的]◆)`);
const TO_ME = new RegExp(`[给发送塞包转打还]了?[我咱]们?(?=了|的?◆|[${GIVE}交打]|$)|[打转寄汇发送]来`);
const TO_MY_PEOPLE = new RegExp(`给了?[我咱]们?(?:家|的)?${PERSON}`); // “给我爸的”不是给我
const TO_OTHER = new RegExp(`给了?[^◆了的过${GIVE}我咱]{1,8}(?=[◆了的${GIVE}交]|$)`);
const RECEIVES = /(?<!被)(?:收(?![割音纳藏银件拾据])|[抢拆]|拿(?!去)|领(?!导))|得[到了]|[到进入]账|[赚挣]|(?:[房租]客|租户)的?◆/;
export const LOAN = /信用卡|花呗|借呗|白条|贷/;
export const PAID = /付|缴|交(?!通)/;
const SPENT = /花[了掉完]|支出|[亏输]了|拿去|用来|还(?:信用卡|花呗|借呗|白条|[房车]?贷)/;
/** 没说是谁给的：“给的红包”两种都可能；“同事结婚发红包”“开工发红包”多半是别人发、自己领 */
const UNCLEAR = new RegExp(`[${GIVE}]的◆|(?:开工|年会|${EVENT})[^给包送塞封随]*发`);

/** 句子里的那笔钱已经换成 ◆ */
export function direction(words: string, { usual, payee }: Pick<Money, "usual" | "payee">): TxType | null {
  const joined = words.replace(/\s+/g, "").replace(/退(?=[休伍])/g, "");
  if (/扣|罚/.test(joined)) return null;
  const toMe = TO_ME.test(joined);
  const toOther = !toMe && (TO_MY_PEOPLE.test(joined) || TO_OTHER.test(joined));
  if (!toMe && !toOther && /给[^◆]{0,6}[我咱]/.test(joined)) return null; // “给我和老婆的”

  const before = (verb: RegExp) => { const at = words.search(verb); return at < 0 ? null : who(words.slice(0, at)); };
  const giver = before(GIVES);
  const receiver = before(RECEIVES);
  const salary = usual === "收入";
  const collected = receiver === "别人" && usual === "支出"; // “房东收房租”“同事收份子钱”：别人来收，是我出钱
  const received = receiver !== null && !collected && (
    receiver === "没说" || receiver === "我" || salary || /收到|账|收入/.test(joined)
    || (receiver === "别人" ? new RegExp(KIDS).test(joined) : usual === null)); // 孩子收的压岁钱也算家里的
  const spent = collected || SPENT.test(joined)
    || Boolean(payee && new RegExp(`(?<![做当干])(?:${payee})的?◆`).test(joined)) // “做保洁工资”是自己挣的
    || (salary && giver !== "别人" && (PAID.test(joined) || /◆.*(?:[吃喝]|买(?!家)|请客)/.test(joined))); // “工资到手先吃顿好的”

  // 又是收到、又提到给别人或花掉，说不清这笔钱是进是出
  if (toMe || received || giver === "别人") return toOther || spent ? null : "收入";
  if (spent) return "支出";
  if (giver === "认不出") return salary && !toOther ? "收入" : null;
  if (receiver !== null || (joined.includes("退") && !toOther)) return null; // “公寓收房租”“退礼金”，不知道是谁收、谁退
  if (toOther || (giver === "我" && !salary)) return "支出";
  return giver === "没说" && !salary && !UNCLEAR.test(joined) ? "支出" : usual;
}

/** 句子主要在说哪种钱。“奖学金请客”“生活费买菜”是拿它去花，不算 */
function findMoney(text: string, categories: Category[]): Money | undefined {
  const has = (after: string) => ({ name }: Money) => new RegExp(`(?:${name.source})${after}`).test(text);
  return MONEY.find(has("\\s*$"))
    ?? MONEY.find((money) => categories.length === 1 && categories[0] === money.category && money.name.test(text))
    ?? (categories.length ? undefined : MONEY.find(has("(?=[\\s到进入发给打转付交收领赚挣下了啦又])")));
}

/** 不是在说这类钱时返回 undefined；说不清时返回 null */
export function namedMoney(text: string, categories: Category[]): TxType | null | undefined {
  const money = findMoney(text, categories);
  return money && direction(text.replace(new RegExp(`(?:${money.name.source})+`, "g"), "◆"), money);
}
