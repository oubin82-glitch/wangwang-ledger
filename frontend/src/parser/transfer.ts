/**
 * 钱只是换个地方放：存钱、取钱、转到自己别的账户、理财、还信用卡。
 * 照样记下来，但不计入收支：信用卡花掉的钱，买东西那天已经记过一次了。
 */
import type { Draft, TxType } from "../types";
import { matchCategories } from "./category";
import { namedMoney } from "./giving";
import { PERSON, who } from "./who";

const NAMED_BANK = "工商|农业|中国|建设|交通|招商|邮政|邮储|中信|平安|浦发|民生|光大|广发|兴业|农商";
const BANK = `(?:[工农中建交招]行|(?:${NAMED_BANK}|手机|网上)?银行|(?:${NAMED_BANK})(?=信用卡))`;
const TERM = "(?:[一二三五六两半\\d]+个?[年月])?定期(?:[一二三五六两半\\d]+个?[年月])?";
/** 自己的账户。饭卡、会员卡、加油卡不算：存进去就是花掉了 */
const ACCOUNT = `(?:余额宝|[存零]钱罐|零钱通?|理财通|余利宝|小荷包|小金库|钱包|余额|存折|${TERM}|活期|大额存单|微信|支付宝|(?:股票|证券|基金|理财|炒股)账[户号]|${BANK}(?:储蓄|借记)?卡?|(?:储蓄|借记|工资)卡)`;
/** “进余额宝”“到我卡里”“给自己” */
const INTO = `[了到入进给去回在笔\\s]*(?:我?自己|我)?的?(?:另一张|另外一张|别的)?(?:${ACCOUNT}|卡|自己)[里上]?(?=[\\s了买存转]|$)`;
const PRODUCT = "(?:理财(?:产品|通)?|基金|股票|炒股|国债|债券|(?:大额)?存单|可转债|新股|ETF|[债货股]基(?!地)|纸黄金|积存金|A\\s*股|[港美]股)";
const FUND = "(?:余额宝|零钱通|理财通|余利宝)";
const SAVE = "(?<![内保生库寄留现封缓取])存";

const INVEST = new RegExp(
  `(?:买入?|投资?|申购|认购|[加补建减清]仓|定投|赎回|卖[出掉]?)了?[点些只]?\\s*(?:支付宝|[^\\s交付缴捐]){0,8}?${PRODUCT}(?=[\\s了]|$)` +
  `|${PRODUCT}[^\\s]{0,3}(?:[加补建减清]仓|定投|赎回|到期|[买卖][了掉出入]*(?=\\s|$)|申购|转[入出]|取[出回]|[又再]?[加投]了?\\s*$)|(?:${TERM}(?:存款)?|存款)(?:到期|转[入出])` +
  `|^\\s*${ACCOUNT}?${PRODUCT}\\s*$|(?<![固指限])定投(?!放)|[加补]仓(?![库鼠])|打新股`);
const MOVE = new RegExp(
  `(?:转(?:账|钱|存)?|提(?!现)|放|${SAVE}钱?)了?${INTO}|充值?[到进]?(?:微信)?(?:${FUND}|零钱)` +
  `|(?:[往向]|给自己)(?:我的?)?${ACCOUNT}[里上]?[又再]?[转存放打投加]` +
  `|从?${FUND}[^\\s]{0,2}(?:转了?\\s*(?:入|回|出来?)|放了?\\s*$)|^\\s*(?:${FUND}|${TERM})\\s*$`);
const DEPOSIT = new RegExp(`(?:(?<!固)定)?${SAVE}(?:[了点些下够]|起来|进去|一?笔|一半)*(?:(?=\\s|$)|首付|工资|[^\\s费押订定证]{0,3}[钱金款](?![罐包]))|攒[了点些下]*(?:钱|\\s|$)|储蓄(?!卡)`);
const WITHDRAW = /取(?:[了点些回]|出来?)*(?:(?=\s|$)|钱(?!包)|现(?![场货做])|款(?![式机])|存款|定期)|提款(?!机)|提现(?![车房货])|提[了点些]*\s*现金/;

const CARD = `(?:${BANK})?(?:信用卡|花呗|(?:京东)?白条|分付|(?:美团|抖音|京东|携程|滴滴|支付宝)月付|卡债)`;
const PAY_OFF = "还(?![剩差欠有没能不])[款了清]*";
/** “还招行卡”是还信用卡 */
const BANK_CARD = "(?:[工农中建交招]行|招商|中信|平安|浦发|民生|光大|广发|兴业)卡";
const REPAY = new RegExp(
  `${CARD}[^\\s]{0,4}(?:${PAY_OFF}|扣|账单|欠款)|${PAY_OFF}[^用刷买办开贷]{0,8}?(?:${CARD}|月付|${BANK_CARD})(?:的?最低还款)?|(?:[交缴结]|(?<!支)付(?!款))清?[^用刷买办开]{0,8}?${CARD}` +
  `|^\\s*(?:\\d+月份?|[上这本]个?[月期])?的?${CARD}(?:分期)?\\s*$`);
/** “还上个月的花呗”说的是哪一期账单，不是哪天还的 */
export const BILL_MONTH = new RegExp(`(?<=还[^\\s]{0,2})上个?月的?(?=${CARD})|上个?月的?(?=${CARD}[^\\s]{0,3}(?:还|账单|欠款))`);

/** 手续费、利息、亏了、赚了，是真的花掉或挣到；理财课、股票书是买东西。“转微信 200”没说转给谁 */
const REAL = /[费税息]|亏|赔|赚|挣|盈|收益|分红|[涨跌罚]|逾期|违约|滞纳|割肉|[课书]|考试|软件|红包|^\s*转了?(?:微信|支付宝)\s*$/;
const FAMILY = "[给帮替]自己|给(?:孩子|宝宝|娃|小孩|儿子|女儿|闺女)"; // 给孩子存的，还是自家的钱
/** 顺带说到的话，不影响是谁在存、在取 */
const ASIDE = new RegExp(`${FAMILY}|给\\s*$|自己|(?:去|到|在|从|往|把|用|拿)?\\s*(?:我的?)?(?:${ACCOUNT}|ATM机?|(?:自动)?[取存]款机|柜台|卡)[里上]?` +
  "|(?:把|发了?|拿|用|剩下?的?|的)?(?:工资|奖金|年终奖|压岁钱|钱)(?:发了|到[手账]了?|下来了?)?|剩下?的?|终于|固定|坚持|强制|开始|先|直接|每个?[天周月]|[本这上今]个?[月周年]|[去多]\\s*$|^\\s*把", "gi");

/** 金额前面和后面的话。是自己的钱换个地方放时，返回往外走还是往回来；不是就返回 null */
export function moved(before: string, after = ""): TxType | null {
  const text = `${before} ${after}`;
  if (REAL.test(text)) return null;
  /** 说清了放到哪、买了什么（sure），前面有认不出的词也算；“理发店存了 500”“张伟转到我卡里”不算 */
  const mine = (at: number, sure: boolean) => {
    const rest = text.slice(0, at).replace(ASIDE, " ");
    const giver = who(rest);
    return giver === "没说" || giver === "我" || (sure && giver === "认不出" && !/[给帮替]/.test(rest));
  };

  const repay = text.search(REPAY);
  if (repay >= 0) {
    // “帮我妈还信用卡”“还老婆的信用卡”是替别人花的钱；没说“还”的，还可能是用信用卡付别的
    const others = new RegExp(`[帮替](?!自己)|给(?!自己|(?:我的?)?${CARD})|${PERSON}的?${CARD}`).test(text.replace(new RegExp(BANK, "g"), ""));
    return !others && mine(repay, true) && (/还/.test(text) || !matchCategories(text.replace(new RegExp(CARD), " ")).length) ? "支出" : null;
  }

  const pattern = [INVEST, MOVE, DEPOSIT, WITHDRAW].find((p) => p.test(text));
  const found = pattern && text.match(pattern);
  const sure = pattern === INVEST || (pattern === MOVE && /存|[宝通]|[定活]期/.test(found![0].replace("支付宝", "")));
  if (!found || !mine(found.index!, sure)) return null;
  // “奖金 600 存起来”“工资转到卡里 900”说的是进账，“把工资 600 存了”“工资转到余额宝”说的是挪钱
  const subject = !pattern.test(before) ? before : pattern === MOVE && !sure ? text.slice(0, found.index) : "";
  if (!/^\s*把/.test(before) && namedMoney(subject, []) !== undefined) return null;

  const rest = text.slice(found.index! + found[0].length).replace(pattern === DEPOSIT ? new RegExp(FAMILY) : "", "");
  if (/[给还借付交]|[买换]了|(?<!零)花(?!呗)/.test(rest)) return null; // “取钱给我妈”，钱已经花出去了
  if (pattern === WITHDRAW && (/[买扣]/.test(rest) || matchCategories(text).some((c) => c !== "工资"))) return null; // “取钱买菜”
  // “存钱到会员卡”“存了 500 理发”是预付，也是花掉了；“存钱旅游”是攒着
  if (pattern === DEPOSIT && (/[到进入在]/.test(rest) || !(/[钱金款首资]/.test(found[0]) || /^\s*(?:现金|备用|应急)?\s*$/.test(rest)))) return null;
  return /赎回|到期|卖|[减清]仓|提现/.test(text) ? "收入" : "支出";
}

/** 修改账单、固定支出只有备注，没有原话 */
export const isMove = (note: string) => moved(note) !== null;

/** 已经看明白的“还了信用卡”“转账到银行卡”，不用再因为“还了”“转账”问一次 */
export function withoutMoves(text: string, drafts: Draft[]): string {
  if (!drafts.some((d) => d.counted === false)) return text;
  return [REPAY, INVEST, MOVE, DEPOSIT].reduce((rest, pattern) => rest.replace(new RegExp(pattern.source, "g"), " "), text);
}
