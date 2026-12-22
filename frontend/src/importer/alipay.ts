import { matchCategories } from "../parser/category";
import type { Category } from "../types";
import { readDeclared, readTable, text, toCents, toDate, type Bill, type BillRow, type Cell, type RawRecord } from "./table";

const REQUIRED = ["交易时间", "交易分类", "收/支", "金额", "交易状态", "交易订单号"];

const CATEGORY_MAP: Record<string, Category> = {
  餐饮美食: "餐饮", 交通出行: "交通", 爱车养车: "交通",
  服饰装扮: "购物", 日用百货: "购物", 数码电器: "购物", 家居家装: "购物", 母婴亲子: "购物", 美容美发: "购物",
  充值缴费: "居住", 住房物业: "居住",
  酒店旅游: "娱乐", 文化休闲: "娱乐", 运动户外: "娱乐",
  医疗健康: "医疗", 教育培训: "学习",
  转账红包: "人情", 公益捐赠: "人情",
};

export function parseAlipay(rows: Cell[][]): Bill {
  const { preamble, records } = readTable(rows, REQUIRED);
  const id = (r: RawRecord) => text(r["交易订单号"]);
  const isRefund = (r: RawRecord) => text(r["交易状态"]) === "退款成功" && text(r["收/支"]) !== "支出";

  // 退款单号 = 原单号 + "_" + 后缀，据此找到原单；同一原单可能分几次退
  const originals = records.filter((r) => !isRefund(r));
  const refunded = new Map<string, number>();
  const matchedRefunds = new Set<RawRecord>();
  for (const refund of records.filter(isRefund)) {
    const original = originals.find((r) => id(refund).startsWith(`${id(r)}_`));
    if (!original) continue;
    matchedRefunds.add(refund);
    refunded.set(id(original), (refunded.get(id(original)) ?? 0) + toCents(refund["金额"]));
  }

  const computed = { income: 0, expense: 0, neutral: 0 };
  const result = records.map((r): BillRow => {
    const direction = text(r["收/支"]);
    const kind = text(r["交易分类"]);
    const amount = toCents(r["金额"]);
    const closed = text(r["交易状态"]) === "交易关闭";
    const refund = refunded.get(id(r)) ?? 0;
    const net = amount - refund;
    const description = text(r["商品说明"]) || text(r["交易对方"]);
    const guessed = matchCategories(description);

    if (direction === "收入") computed.income += amount;
    else if (direction === "支出") computed.expense += closed ? 0 : net;
    else computed.neutral += amount;

    const row: BillRow = {
      transactionId: `alipay:${id(r)}`,
      date: toDate(r["交易时间"]),
      amountCents: amount,
      type: direction === "收入" || isRefund(r) ? "收入" : "支出",
      category: CATEGORY_MAP[kind] ?? (guessed.length === 1 ? guessed[0] : "其他"),
      note: [description || kind, text(r["备注"])].filter(Boolean).join(" "),
      merchant: description || kind,
      status: "正常",
    };

    if (closed) return { ...row, status: "跳过", reason: "交易关闭，没有实际付款" };
    if (matchedRefunds.has(r)) return { ...row, status: "跳过", reason: "退款，已从原单扣除" };
    if (isRefund(r)) return { ...row, status: "待定", reason: "退款，但文件里找不到原单" };
    if (net <= 0) return { ...row, status: "跳过", reason: "已全额退款" };
    if (direction !== "收入" && direction !== "支出") return { ...row, status: "待定", reason: "支付宝标为不计收支" };
    if (kind === "转账红包") return { ...row, status: "待定", reason: "转账或红包" };
    if (kind === "信用借还") return { ...row, status: "待定", reason: "信用卡或花呗还款，可能与消费重复" };
    if (refund > 0) {
      return { ...row, amountCents: net, note: `${row.note}（已扣退款 ${(refund / 100).toFixed(2)}）` };
    }
    return row;
  });

  return { platform: "支付宝", rows: result, declared: readDeclared(preamble), computed };
}
