/**
 * 钱是进是出，先看谁给谁：“奶奶给的红包”是收，“给奶奶的红包”是支。
 * 没说谁给谁，再看是什么钱：工资、奖学金是收，房租、份子钱是支；红包、生活费两种都可能，返回 null，由用户确认。
 */
import type { Category, TxType } from "../types";
import { ALLOWANCE } from "./words";

const SURNAME = "[王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘蒋蔡余杜叶程苏魏吕丁沈姚卢姜崔钟谭陆汪范金石廖贾夏方白邹孟熊秦邱江尹薛段雷侯龙史陶黎贺顾毛郝龚邵钱严武戴莫孔汤]";
const KIDS = "孩子|宝宝|娃|小孩|儿子|女儿|闺女|弟弟?|妹妹?";
const PERSON = "(?:[大二三四五六小老堂表干亲外阿岳]?[爸妈爷奶公婆姥舅叔伯姑姨婶嫂哥姐弟妹爹娘父母夫]子?" +
  "|儿子|女儿|闺女|孩子|宝宝|娃|小孩|[侄孙][子女]|外甥女?|媳妇|爱人|对象|[男女]朋?友|妻子|丈夫|老?丈人|亲戚|亲家|长辈|晚辈|家长|家人|家里人?" +
  "|领导|客户|客人|顾客|乘客|买家|学生|甲方|房东|[房租]客|租户|公司|单位|部门|工会|HR|同事|朋友|室友|闺蜜|邻居|网友|群[主友]|学[长姐弟妹]|师[兄姐弟妹]|别人|人家|大家|[他她]" +
  `|老?同学|${SURNAME}?(?:老师|师傅|经理|主管|班?主任|医生|教练|老板娘?|[班店校队组部院村]长)|${SURNAME}[总哥姐叔姨婶伯]|[老小]${SURNAME})们?`;
const PEOPLE = `(?:[我咱]们?)?(?:家|的)?${PERSON}(?:[和跟、]?${PERSON})*`; // “我妈”“爷爷奶奶”“爸爸和妈妈”
const ONLY_PEOPLE = new RegExp(`^${PEOPLE}$`);

interface Money {
  name: RegExp;
  category: Category;
  /** 没说谁给谁时，通常是收还是支；null 表示两种都可能 */
  usual: TxType | null;
  /** 写在前面就是替他们出的钱：“保姆工资”“孩子零花钱” */
  payee?: string;
}

const MONEY: Money[] = [
  { // “一个大红包”“生日红包”整个算一个词；“红包袋”“红包封面”是买的东西，不算
    name: /(?:[一两二三几]?个)?大?小?(?:新年|过年|春节|生日|结婚|新婚|满月)?(?:红包(?![袋壳皮]|封(?!了))|压岁钱)/,
    category: "人情", usual: null,
  },
  { name: /份子钱?|礼金|随礼/, category: "人情", usual: "支出" },
  { name: /收租(?!金)/, category: "居住", usual: "收入", payee: "房东" },
  { name: /房租|租金/, category: "居住", usual: "支出" },
  {
    name: new RegExp(`工资(?![卡条单])|薪[水资]|奖金|年终奖|全勤奖|绩效|提成|稿费|(?<![给付发])兼职|奖学金|助学金|补贴|津贴|过节费|加班费|高温费|(?<=发了?)生活费|${ALLOWANCE.source}`),
    category: "工资", usual: "收入", payee: "保姆|阿姨|月嫂|护工|钟点工|小时工|临时工|工人|员工|店员|师傅|保洁",
  },
  { name: /生活费|零[花用]钱/, category: "人情", usual: null, payee: KIDS },
];

const EVENT = "(?:结婚|婚礼上?|订婚|出嫁|喜酒|满月酒?|百天|周岁|生日|大寿|乔迁|搬家|升学宴?|考上大学|毕业|生孩子|住院)";
/** 说的是什么日子、在哪、怎么发，不是谁发的 */
const ASIDE = new RegExp([
  "在?(?:家族?|家庭|公司|工作|部门|班级?|同学|同事|小区|业主|朋友|亲友|项目)?群(?![主友])里?",
  `[^ ]{0,8}${EVENT}(?:那天|当天|的?时候?)?`, // “同事结婚给红包”是我给，不是同事给
  `(?:去|回|到|在|看望?|探望|拜访|陪|走)+(?:${PEOPLE}|老家|娘家|家|公司|学校|医院)(?:家|那[里边儿]?)?里?`,
  "过年|过节|拜年|新年|新春|春节|除夕|元旦|元宵节?|中秋节?|端午节?|国庆节?|情人节|七夕|儿童节|教师节|大?年?初[一二三四五六七八九十]",
  "早上|上午|中午|下午|晚上|[昨今]晚|周末|刚刚?|刚才|又|也|都|就|还|再|偷偷|悄悄|主动|顺便|特[地意]|专门|提前|补",
  "[楼隔][上下壁]|[一二三四五六]楼|对门|到期|过?来|[用在是◆]",
].join("|"), "g");

const GIVE = "给发包送塞封转随付缴汇寄";
const GIVES = new RegExp(`[${GIVE}]|交(?!通)|打(?=[来给钱◆]|[了的]◆)`);
const TO_ME = new RegExp(`[给发送塞包转打]了?[我咱]们?(?=了|的?◆|[${GIVE}交打]|$)|[打转寄汇发送]来`);
const TO_MY_PEOPLE = new RegExp(`给了?[我咱]们?(?:家|的)?${PERSON}`); // “给我爸的”不是给我
const TO_OTHER = new RegExp(`给了?[^◆了的过${GIVE}我咱]{1,8}(?=[◆了的${GIVE}交]|$)`);
const RECEIVES = /(?<!被)(?:[收抢拆]|拿(?!去)|领(?!导))|得[到了]|[到进入]账|赚|(?:[房租]客|租户)的?◆/;
const SPENT = /花[了掉完]|支出|[亏输]了|拿去|用来|还(?:信用卡|花呗|借呗|白条|[房车]?贷)/;
const PAID = /付|缴|交(?!通)/;
/** 没说是谁给的：“给的红包”两种都可能；“同事结婚发红包”“开工发红包”多半是别人发、自己领 */
const UNCLEAR = new RegExp(`[${GIVE}]的◆|(?:开工|年会|${EVENT})[^给包送塞封随]*发`);

/** 看动词前面的话，判断是谁 */
function who(before: string): "我" | "别人" | "没说" | "认不出" {
  const rest = before.replace(ASIDE, " ").trim();
  if (!rest) return "没说";
  if (/^[我咱]们?$/.test(rest)) return "我";
  return rest.split(/\s+/).every((word) => ONLY_PEOPLE.test(word)) ? "别人" : "认不出";
}

/** 句子里的那笔钱已经换成 ◆ */
function direction(words: string, { usual, payee }: Pick<Money, "usual" | "payee">): TxType | null {
  const joined = words.replace(/\s+/g, "");
  if (/退(?![休伍])|扣|罚/.test(joined)) return null;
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
    || (salary && giver !== "别人" && PAID.test(joined));
  // 又是收到、又提到给别人或花掉，说不清这笔钱是进是出
  if (toMe || received || giver === "别人") return toOther || spent ? null : "收入";
  if (spent) return "支出";
  if (giver === "认不出") return salary && !toOther ? "收入" : null;
  if (receiver !== null) return null; // “公寓收房租”，不知道是不是我收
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

/** “老公给的 1000”“客户给的定金”。已经认出分类的，要明说是钱才算：“老板给的路费”算，“老师发的试卷”不算 */
const GIVEN = /[给转打发汇寄][了的]*(?=钱?\s*$)|[给转打发]了?的(?=[^\s给的了]{1,5}\s*$)/;
const GIVEN_FEE = /[给转打发]了?的(?=[^\s给的了]{0,5}[钱费金款]\s*$)/;
const INCOME = /还我|[给发转打塞]了?我们?\s*$|利息|收益|返现|捡到|中奖|退款|退货|抢红包|卖二手|卖闲置|卖旧|卖废|收到|收入|进账|到账|赚了|赚到|卖了|卖掉|领了|抢到/;

/** 返回收支方向；说不清时为 null（例如只说“红包 200”） */
export function detectType(rawText: string, categories: Category[]): TxType | null {
  const text = rawText.replace(/微信|支付宝|现金|[这上每]个?(?:月|周|星期)|[今去每]年/g, "") // 和谁给谁无关
    .replace(/发小(?!红包)/g, "朋友"); // “发小”里的“发”不是动词
  const money = findMoney(text, categories);
  if (money) return direction(text.replace(new RegExp(`(?:${money.name.source})+`, "g"), "◆"), money);
  const given = text.match(categories.length ? GIVEN_FEE : GIVEN);
  if (given) return direction(`${text.slice(0, given.index)}${given[0]}◆`, { usual: "支出" }) ?? (given[0].includes("的") ? null : "支出");
  if (!INCOME.test(text)) return "支出";
  return text.includes("送") ? null : "收入";
}
