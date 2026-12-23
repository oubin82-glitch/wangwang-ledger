/**
 * 钱是进是出，按这个顺序看：
 * 1. 卖东西，是收
 * 2. 有名字的钱（红包、房租、工资），看谁给谁，见 giving.ts
 * 3. 还钱、赔钱、退钱、报销，也看是谁给的
 * 4. “老公给的 1000”“客户打款 900”
 * 5. 说明进账的词：收到、赚、中奖、利息……
 * 都没有，就是支出。看不出谁给谁时返回 null，由用户确认。
 */
import type { Category, TxType } from "../types";
import { matchCategories } from "./category";
import { direction, LOAN, namedMoney, PAID } from "./giving";
import { PERSON, who } from "./who";

const SELF = `[我咱](?!们?(?:家|的)?${PERSON})`; // “还我妈钱”不是还给我

/** 花钱才有的分类。“麻将”两种都可能：花钱玩、赢了钱 */
const isSpending = (category: Category) => !["工资", "娱乐", "其他"].includes(category);

const SELL = new RegExp([
  "(?<![外售贩专特烧热叫拍义甩])卖(?![部铺店场家相萌惨力的得])|出(?:了|掉)?闲置|转让(?![费的押定])", // “外卖”“小卖部”不算
  "闲鱼[^\\s]{0,4}出(?![现来去事问价])|(?:转转|二手)[^\\s]{0,4}出[了掉](?!事|问题)|出了[一两]?[台部双件套](?![事钱分])", // “闲鱼出了个耳机”
  "把[^\\s]{1,8}(?<![付拿转借支花掏取钱费])出[了掉]了?\\s*$|(?<![付拿转借支掏])出给(?!我)",
].join("|"));
/** “相机出了 900”“票转出去了 180”，多半是转手卖了，但不敢肯定。“衣服我出了 50”是付了钱 */
const RESOLD = new RegExp(`(?<![付拿转借支花掏取多超我咱他她们人各都]|${PERSON})出[了掉]了?\\s*$`);
const PASSED_ON = /转(?:掉|出去)了?\s*$/;
/** “卖菜阿姨”“路边卖烤红薯的”“学长卖给我的”，是我在买；“卖鞋运费”也是我出钱 */
const SELLER = new RegExp(`买|卖[^\\s了掉给我]{1,4}(?:的(?!钱)|阿姨|大[妈爷叔姐哥]|老板|小哥|师傅|那|摊|店)|卖给了?${SELF}|费\\s*$`);
/** “卖菜 50”多半是“买菜”打错了，先问；“卖鸡蛋的钱”“摆摊卖水果”不会错 */
const isTypo = (text: string, categories: Category[]) => categories.includes("餐饮") && !/的钱|收入|[摆出]摊/.test(text);
const isSale = (text: string) => SELL.test(text) && !SELLER.test(text);

const JOB = "(?:跑|开|送|做|当)(?:滴滴|网约车|顺风车|外卖|快递|代驾|家教|直播|主播)|跑单|接(?:单|活|顺风车|家教)|群演|代课|日结|[摆出]摊";
const EARNED = new RegExp(`${JOB}|[赚挣](?!钱宝)|收了?\\s*$`);

/** 卖书的钱不算“学习”，送外卖挣的钱不算“餐饮” */
export function incomeCategories(text: string, categories: Category[]): Category[] {
  if (isSale(text)) return ["其他"];
  return EARNED.test(text) && categories.some(isSpending) ? ["工资"] : categories;
}

/** 没说是谁时，还和赔是我出，退和报销是我收 */
const BACK: { verb: RegExp; alone: TxType }[] = [
  { verb: /还(?![要是有没能会想买吃喝交付花去在送点充缴加报订])(?=[^\s了]{0,6}[钱费款]|[了的清完给我]|\s*$)/, alone: "支出" }, // “还买了水”不是
  { verb: /赔(?![罪礼])/, alone: "支出" },
  { verb: /(?<![进后倒早辞不])退(?![休伍烧热役出化步换改租潮而]|宿(?!费)|房(?![费款])|学(?!费))/, alone: "收入" }, // “退烧药”“退租”不是
  { verb: /报销(?!用|单|材料|前)|[钱费票]报了\s*$/, alone: "收入" },
];
const NOT_BACK = new RegExp([
  "退(?:货|票|订|件)[^\\s]{0,3}费|寄[^\\s]{0,3}退|退[^\\s]{0,3}(?:寄|邮|损失)|退[^\\s]*(?<!折)扣", // 花的是邮费、手续费
  "退[^\\s]*[又再新][^\\s]?[买点订换]|[不没][给能让]退|没退|退不[了掉]",
  "(?:能|可以?|待|要|(?<!工)会|[未没等])[^\\s]{0,3}报销", // 报销还没到手
].join("|"));
const BACK_TO_ME = new RegExp(`(?:[还退赔]|报销)了?给?${SELF}|给${SELF}们?(?:[还退赔]|报销)|欠了?${SELF}|[险方][^\\s]{0,2}赔`); // “碎屏险赔了”“肇事方赔”
const BACK_TO_OTHER = new RegExp(`(?:还|退|赔偿?|报销)了?给(?![了的\\s])|给[^\\s]{1,6}(?:[还退赔]|报销)|[还赔]了?(?:${PERSON}|[他她])`);

function payBack(text: string): TxType | null | undefined {
  const { verb, alone } = BACK.find((back) => back.verb.test(text)) ?? {};
  if (!verb || !alone) return undefined;
  if (NOT_BACK.test(text)) return "支出";
  if (BACK_TO_ME.test(text)) return "收入";
  if (BACK_TO_OTHER.test(text) || (alone === "支出" && (LOAN.test(text) || /股票|炒股|基金|理财|生意|利息|^\s*[把欠]/.test(text)))) return "支出";
  if (/[帮替]/.test(text)) return null;
  const giver = who(text.slice(0, text.search(verb)));
  if (giver === "别人") return "收入"; // “朋友还了”“保险赔了”“房东退押金”
  return giver === "认不出" && alone === "支出" ? null : alone; // “张伟还了 200”先问；“衣服退了”是收
}

/** “老公给的 1000”“客户打款 900”。已经认出分类的，要明说是钱才算：“老板给的路费”算，“老师发的试卷”不算 */
const GIVEN = /(?:[给转打汇寄塞]|(?<![沙理头假批美染烫])发)来?[了的]*(?=[钱款账]?\s*$)|[给转打发]了?的(?=[^\s给的了]{1,5}\s*$)/;
const GIVEN_FEE = /(?:[给转发]|打(?!的车))了?的(?=[^\s给的了]{0,5}[钱费金款]\s*$)/;
/** “老公给我买菜钱 200”是收，“老公给我交话费 50”是他付了 */
const GIVES_ME_FEE = new RegExp(`[给发转打塞]了?给?${SELF}们?(?![的交付充缴出垫还报])[^\\s]{1,5}[钱费款]\\s*$`);

/** “我妈转到我卡里”“公司打卡上了”“给我卡里转了”。自己转给自己的见 transfer.ts */
const INTO_MY_CARD = /[转打汇存][账款]?(?:[到进](?:我们?的?)?(?:(?:银行|工资)?卡|账户)?|我们?的?(?:(?:银行|工资)?卡|账户)|卡(?=[里上]))[里上]?了?\s*$|(?:往我们?的?(?:(?:银行|工资)?卡)?|给我们?的?(?:银行|工资)?卡)[里上]?[转打汇存]了?\s*$/;

const INCOME = new RegExp([
  "(?<![买卖带做])[给发转打塞付汇]了?给?我们?[了的]?\\s*$", // “室友转我了 60”。“耳机同学卖给我 80”是我在买
  "[打转汇]来[^\\s]{1,6}[钱费款]\\s*$|收到(?!货(?!款)|快递|包裹)|收入了?(?=\\s|$)|[到进入]账|回款|[收要讨]回来?了?\\s*$|收了?\\s*$",
  "收[款账](?![码机])|收(?:[货尾]款|[定订]金|钱(?!码)|息)|提现(?![^\\s]{0,2}[费扣])",
  "(?<![衣本白首带认])领(?:[取到]?了?(?=\\s*$)|了(?=[^\\s]{0,4}[钱费款]\\s*$)|钱)|(?:[捡抽刮]到|抽中|捡|(?<=^\\s*|[我们里群\\s])[抢拿]到)了?钱?\\s*$", // “票抢到了”是买到了
  "[赚挣](?!钱宝)|盈利\\s*$|营业额|营收|利润|回血|(?<!往)返[现点钱]?了?(?=\\s|$)",
  "利息|收益|所得(?!税)|(?:股票|基金|黄金)[^\\s]{0,3}涨",
  "[获得]奖(?![状杯牌证])|中[了过到]?(?:大?奖|彩票)|(?<![抽颁刮])奖了?\\s*$|(?<![看选相])中了(?![暑毒招邪病木计])|赢(?![家在])",
  "(?:房子?|房间|车位|商铺|门面|店面|仓库)出租|出租(?:房子|房间|车位|商铺|门面|店面)",
  `(?:${JOB})\\s*$`, // “跑滴滴 200”是挣的，“跑滴滴加油 200”不是
].join("|"));
/** 有收入的词，但不一定是我收：群收款可能是我付，提现只是换个地方放，代课可能是请人代 */
const MAYBE = /群里?收款|AA\s*收款|输赢|送(?!外卖|快递)|代课\s*$|(?<!拼多多|抖音|快手|淘宝|头条|极速版|闲鱼)提现/i;

/** “赢了比赛请客”“收到快递付了运费”：收入的词后面又说到花钱，说不清。“收到打车费”不算 */
function spendsAfter(word: string, after: string): boolean {
  if (word.startsWith("收入")) return false;
  if (/[付缴](?!款)|花[了掉完]|充值/.test(after)) return true;
  if (/^[收领赚挣]/.test(word) && /[钱款费]\s*$/.test(after)) return false;
  return /买(?!家)/.test(after) || matchCategories(after).some(isSpending);
}

/** 返回收支方向；说不清时为 null（例如只说“红包 200”） */
export function detectType(rawText: string, categories: Category[]): TxType | null {
  if (isSale(rawText)) return isTypo(rawText, categories) ? null : "收入";

  const text = rawText.replace(/微信|支付宝|现金|[这上每]个?(?:月|周|星期)|[今去每]年/g, "") // 和谁给谁无关
    .replace(/发小(?!红包)/g, "朋友").replace(/上交/g, "交"); // “发小”里的“发”不是动词
  const named = /报销/.test(text) ? undefined : namedMoney(text, categories);
  if (named !== undefined) return named;

  const back = payBack(text);
  if (back !== undefined) return back;

  const card = text.search(INTO_MY_CARD);
  if (card >= 0) {
    const from = text.slice(0, card).replace(/给我们?$/, "");
    const giver = who(from);
    if (giver === "别人" || giver === "没说") return "收入";
    if (giver === "认不出" && !/[给帮替]/.test(from)) return null; // “张伟转到我卡里”先问
  }

  const given = text.match(categories.length ? GIVEN_FEE : GIVEN);
  if (given) return direction(`${text.slice(0, given.index)}${given[0]}◆`, { usual: "支出" }) ?? (given[0].includes("的") ? null : "支出");

  const fee = text.search(GIVES_ME_FEE);
  if (fee > 0 && who(text.slice(0, fee)) === "别人") return "收入";

  if (PASSED_ON.test(text) || (categories.includes("购物") && RESOLD.test(text))) return null;
  const income = text.match(INCOME);
  if (!income || /罚|逾期|亏|税\s*$/.test(text)) return "支出"; // “利息税”
  if (/利息/.test(text) && (LOAN.test(text) || PAID.test(text) || /还/.test(text))) return "支出";
  if (MAYBE.test(text) || spendsAfter(income[0], text.slice(income.index! + income[0].length))) return null;

  const at = text.search(/收(?![到入回])/);
  if (at < 0) return "收入";
  // “老师收钱 50”是我交给老师；“聚餐收款 80”可能是我付；“停车场收了 10”认不出是谁。“给人修电脑收了 50”是我收
  const collector = who(text.slice(0, at));
  if (collector === "别人" || (/收[款钱账]/.test(text) && categories.some(isSpending))) return null;
  return collector === "认不出" && /收了?\s*$/.test(text) && !/^\s*[给帮替]/.test(text) ? null : "收入";
}
