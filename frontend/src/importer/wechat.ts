import { matchCategories } from "../parser/category";
import { readDeclared, readTable, text, toCents, toDate, type Bill, type BillRow, type Cell, type RawRecord } from "./table";

const REQUIRED = ["交易时间", "交易类型", "交易对方", "收/支", "金额(元)", "当前状态", "交易单号"];
const NEUTRAL = /提现|充值|信用卡还款|理财通|零钱通/;

export function parseWechat(rows: Cell[][]): Bill {
  const { preamble, records } = readTable(rows, REQUIRED);
  const isRefund = (r: RawRecord) => text(r["交易类型"]).includes("退款");
  const status = (r: RawRecord) => text(r["当前状态"]);

  /** 部分退款时，原单状态里会写退了多少，例如“已退款(￥5.00)” */
  const partialRefund = (r: RawRecord) => {
    const match = status(r).match(/已退款[（(]?[¥￥]([\d.,]+)/);
    return match ? toCents(match[1]) : 0;
  };

  // 退款行的单号和原单对不上，改用“同商户 + 同金额 + 原单写明已退款”来对应
  const used = new Set<RawRecord>();
  const matchedRefunds = new Set<RawRecord>();
  for (const refund of records.filter(isRefund)) {
    const amount = toCents(refund["金额(元)"]);
    const original = records.find((r) =>
      !isRefund(r) && !used.has(r) && text(r["收/支"]) === "支出" &&
      text(r["交易对方"]) === text(refund["交易对方"]) &&
      ((status(r) === "已全额退款" && toCents(r["金额(元)"]) === amount) || partialRefund(r) === amount));
    if (!original) continue;
    used.add(original);
    matchedRefunds.add(refund);
  }

  const computed = { income: 0, expense: 0, neutral: 0 };
  const result: BillRow[] = [];
  for (const r of records) {
    const direction = text(r["收/支"]);
    const kind = text(r["交易类型"]);
    const amount = toCents(r["金额(元)"]);
    if (direction === "收入") computed.income += amount;
    else if (direction === "支出") computed.expense += amount;
    else computed.neutral += amount;

    const remark = text(r["备注"]);
    const description = [text(r["交易对方"]), text(r["商品"])].filter(Boolean).join(" ");
    const guessed = matchCategories(description);
    const row: BillRow = {
      transactionId: `wechat:${text(r["交易单号"])}`,
      date: toDate(r["交易时间"]),
      amountCents: amount,
      type: direction === "收入" ? "收入" : "支出",
      // 类型为“其他”的多是平台小额返现，商户名没有参考价值，备注更有用
      category: kind !== "其他" && guessed.length === 1 ? guessed[0] : "其他",
      note: (kind === "其他" && remark ? remark : description || remark || kind).slice(0, 60),
      merchant: (kind === "其他" && remark ? remark : text(r["交易对方"]) || description || remark || kind).slice(0, 60),
      status: "正常",
    };

    if (matchedRefunds.has(r)) result.push({ ...row, status: "跳过", reason: "退款，已从原单扣除" });
    else if (isRefund(r)) result.push({ ...row, status: "待定", reason: "退款，但文件里找不到原单" });
    else if (status(r) === "已全额退款") result.push({ ...row, status: "跳过", reason: "已全额退款" });
    else if (NEUTRAL.test(kind) || !["收入", "支出"].includes(direction)) {
      result.push({ ...row, status: "待定", reason: "提现、还款等资金转移，不是消费" });
    } else if (/转账|红包/.test(kind)) {
      result.push({ ...row, category: "人情", status: "待定", reason: "转账或红包" });
    } else if (partialRefund(r) > 0) {
      result.push({ ...row, amountCents: amount - partialRefund(r), note: `${row.note}（已扣部分退款）` });
    } else result.push(row);

    // 手续费只写在备注里，单独列一行让用户决定
    const fee = remark.match(/服务费[¥￥]([\d.,]+)/);
    if (fee && toCents(fee[1]) > 0) {
      result.push({
        ...row, transactionId: `${row.transactionId}#fee`, amountCents: toCents(fee[1]),
        type: "支出", category: "其他", note: `${kind}手续费`, merchant: `${kind}手续费`, status: "待定", reason: "手续费，写在备注里",
      });
    }
  }

  return { platform: "微信", rows: result, declared: readDeclared(preamble), computed };
}
