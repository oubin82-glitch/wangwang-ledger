/**
 * 红包、压岁钱是收的还是发的，要看谁给谁：“奶奶给的红包”是收，“给奶奶的红包”是支。
 * 认得出谁给谁才下结论，认不出就返回 null，由用户确认。
 */
import type { TxType } from "../types";

/** “红包袋”“红包封面”是买的东西，不算红包 */
export const RED_PACKET = /红包(?![袋壳皮]|封(?!了))|压岁钱/;

/** 先把“一个大红包”“生日红包”都换成 ◆，后面只看 ◆ 前后是谁 */
const NOUN = /(?:[一两二三几]?个)?大?小?(?:新年|过年|春节|生日|结婚|新婚|满月|微信|支付宝|现金)?(?:红包|压岁钱)/g;

const SURNAME = "[王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘蒋蔡余杜叶程苏魏吕丁沈姚卢姜崔钟谭陆汪范金石廖贾夏方白邹孟熊秦邱江尹薛段雷侯龙史陶黎贺顾毛郝龚邵钱严武戴莫孔汤]";
const PERSON = "(?:[大二三四五六小老堂表干亲外阿岳]?[爸妈爷奶公婆姥舅叔伯姑姨婶嫂哥姐弟妹爹娘父母夫]子?" +
  "|儿子|女儿|闺女|孩子|宝宝|娃|小孩|[侄孙][子女]|外甥女?|媳妇|爱人|对象|[男女]朋?友|妻子|丈夫|老?丈人|亲戚|亲家|长辈|晚辈|家长|家人|家里人?" +
  "|领导|客户|甲方|房东|公司|单位|部门|工会|HR|同事|朋友|室友|闺蜜|邻居|网友|群[主友]|学[长姐弟妹]|师[兄姐弟妹]|别人|人家|大家|[他她]" +
  `|${SURNAME}?(?:老师|师傅|经理|主管|班?主任|医生|教练|同学|老板娘?|[班店校队组部院村]长)|${SURNAME}[总哥姐叔姨婶伯]|[老小]${SURNAME})们?`;
const PEOPLE = `(?:[我咱]们?)?(?:家|的)?${PERSON}(?:[和跟、]?${PERSON})*`; // “我妈”“爷爷奶奶”“爸爸和妈妈”
const ONLY_PEOPLE = new RegExp(`^${PEOPLE}$`);

const EVENT = "(?:结婚|婚礼|订婚|出嫁|喜酒|满月酒?|百天|周岁|生日|大寿|乔迁|搬家|升学宴?|考上大学|毕业|生孩子|住院)";
/** 说的是什么日子、在哪、怎么发，不是谁发的 */
const ASIDE = new RegExp([
  `[^ ]{0,8}${EVENT}(?:那天|当天|的?时候?)?`, // “同事结婚给红包”是我给，不是同事给
  `(?:去|回|到|在|看望?|探望|拜访|陪|走)+(?:${PEOPLE}|老家|娘家|家|公司|学校|医院)(?:家|那[里边儿]?)?里?`,
  "过年|过节|拜年|新年|新春|春节|除夕|元旦|元宵节?|中秋节?|端午节?|国庆节?|情人节|七夕|儿童节|教师节|大?年?初[一二三四五六七八九十]",
  "早上|上午|中午|下午|晚上|[昨今]晚|[今去每]年|刚刚?|刚才|又|也|都|就|还|再|偷偷|悄悄|主动|顺便|特[地意]|专门|提前|补",
  "[^ ]{0,3}群(?![主友])里?|微信|支付宝|现金|[用在是◆]",
].join("|"), "g");

const TO_ME = /[给发送塞包]了?[我咱]们?(?=了|的?◆|[发包送塞封转]|$)/;
const TO_MY_PEOPLE = new RegExp(`给了?[我咱]们?(?:家|的)?${PERSON}`); // “给我爸的”不是给我
const TO_OTHER = /给了?[^◆了的过发包送塞封转我咱]{1,8}(?=[◆了的发包送塞封转]|$)/;
const RECEIVED = /(?<!被)(?:[收抢拿拆]|领(?!导))|得[到了]|[到进]账/;
const SPENT = /花[了掉完]|支出|[亏输]了/;
/** 没说是谁给的：“给的红包”两种都可能；“同事结婚发红包”“开工发红包”多半是别人发、自己领 */
const UNCLEAR = new RegExp(`[给发包送塞封]的◆|(?:开工|年会|${EVENT})[^给包送塞封随]*发`);

/** 看动词前面的话，判断是谁给的 */
function whoGives(beforeVerb: string): "我" | "别人" | "没说" | "认不出" {
  const rest = beforeVerb.replace(ASIDE, " ").trim();
  if (!rest) return "没说";
  if (/^[我咱]们?$/.test(rest)) return "我";
  return rest.split(/\s+/).every((word) => ONLY_PEOPLE.test(word)) ? "别人" : "认不出";
}

export function redPacketType(text: string): TxType | null {
  const words = text.replace(NOUN, "◆").replace(/发小/g, "朋友"); // “发小”里的“发”不是动词
  const joined = words.replace(/\s+/g, "");
  const toMe = TO_ME.test(joined);
  const toOther = !toMe && (TO_MY_PEOPLE.test(joined) || TO_OTHER.test(joined));
  const spent = SPENT.test(joined);
  if (!toMe && !toOther && /给[^◆]{0,6}[我咱]/.test(joined)) return null; // “给我和老婆的”

  const verb = words.search(/[给发包送塞封转随]/);
  const giver = verb < 0 ? "认不出" : whoGives(words.slice(0, verb));
  // 又是收到、又提到给别人或花掉，说不清这笔钱是进是出
  if (toMe || RECEIVED.test(joined) || giver === "别人") return toOther || spent ? null : "收入";
  if (spent) return "支出";
  if (giver === "认不出") return null;
  return giver === "没说" && !toOther && UNCLEAR.test(joined) ? null : "支出";
}
