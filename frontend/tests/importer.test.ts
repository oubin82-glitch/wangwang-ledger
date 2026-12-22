import { describe, expect, it } from "vitest";
import { buildPreview, decodeCsv, parseCsv, parseRows, toEntries } from "../src/importer";
import { entry } from "./helpers";

// 下面全部是按真实表头另造的虚构数据
const ALIPAY_HEADER = ["交易时间", "交易分类", "对方账号", "收/支", "金额", "收/付款方式", "交易状态", "交易订单号", "商家订单号", "备注", ""];
const ali = (id: string, kind: string, direction: string, amount: string, status = "交易成功") =>
  ["2026-12-05 08:00:00", kind, "abc***@example.com", direction, amount, "测试银行", status, `${id}\t`, "m1\t", "", ""];
const alipay = parseRows([
  ["导出信息："], ["收入：0笔 0.00元"], ["支出：3笔 55.00元"], ["不计收支：3笔 133.00元"], ALIPAY_HEADER,
  ali("A1", "餐饮美食", "支出", "20.00"),
  ali("A2", "生活服务", "支出", "40.00"),
  ali("A2_r1", "退款", "不计收支", "5.00", "退款成功"),
  ali("A3", "交通出行", "支出", "28.00", "交易关闭"),
  ali("A3_r1", "交通出行", "不计收支", "28.00", "退款成功"),
  ali("A9_r1", "退款", "不计收支", "100.00", "退款成功"),
]);

const WECHAT_HEADER = ["交易时间", "交易类型", "交易对方", "商品", "收/支", "金额(元)", "支付方式", "当前状态", "交易单号", "商户单号", "备注"];
const wx = (id: string, kind: string, party: string, direction: string, amount: number, status: string, remark = "/") =>
  [new Date("2026-12-05T23:30:00Z"), kind, party, "/", direction, amount, "零钱", status, id, `m${id}`, remark];
const wechat = parseRows([
  ["微信支付账单明细"], ["收入：4笔 171.50元"], ["支出：3笔 65.00元"], ["中性交易：1笔 200.00元"], WECHAT_HEADER,
  wx("W1", "商户消费", "测试火锅店", "支出", 50, "支付成功", "已优惠¥1.00"),
  wx("W2", "商户消费", "测试商店", "支出", 5, "已全额退款"),
  wx("W3", "测试商店-退款", "测试商店", "收入", 5, "已全额退款"),
  wx("W4", "别的平台-退款", "别的平台", "收入", 66, "已全额退款"),
  wx("W5", "转账", "某人", "收入", 100, "已存入零钱"),
  wx("W6", "零钱提现", "测试银行", "/", 200, "提现已到账", "服务费¥0.20"),
  wx("W7", "其他", "某平台", "收入", 0.5, "已到账", "活动红包"),
  wx("W8", "扫二维码付款", "小店", "支出", 10, "已转账"),
]);
const find = (bill: typeof alipay, id: string) => bill.rows.find((r) => r.transactionId.endsWith(`:${id}`))!;

describe("支付宝账单", () => {
  it("合计与文件头部一致", () => {
    expect(alipay.platform).toBe("支付宝");
    expect(alipay.computed).toEqual(alipay.declared);
  });
  it("单号去掉制表符", () => expect(find(alipay, "A1").transactionId).toBe("alipay:A1"));
  it("分类映射", () => expect(find(alipay, "A1")).toMatchObject({ category: "餐饮", status: "正常" }));
  it("部分退款从原单扣除", () => {
    expect(find(alipay, "A2")).toMatchObject({ amountCents: 3500, status: "正常" });
    expect(find(alipay, "A2_r1").status).toBe("跳过");
  });
  it("交易关闭虽然写着支出，也不导入", () => expect(find(alipay, "A3").status).toBe("跳过"));
  it("找不到原单的退款交给用户", () => expect(find(alipay, "A9_r1")).toMatchObject({ status: "待定", type: "收入" }));
});

describe("微信账单", () => {
  it("合计与文件头部一致", () => {
    expect(wechat.platform).toBe("微信");
    expect(wechat.computed).toEqual(wechat.declared);
  });
  it("深夜的账单日期不偏移", () => expect(find(wechat, "W1").date).toBe("2026-12-05"));
  it("按商户名猜分类，猜不出归为其他", () => {
    expect(find(wechat, "W1").category).toBe("餐饮");
    expect(find(wechat, "W8")).toMatchObject({ category: "其他", status: "正常" });
  });
  it("退款和原单一起跳过，不算收入", () => {
    expect(find(wechat, "W2").status).toBe("跳过");
    expect(find(wechat, "W3").status).toBe("跳过");
  });
  it.each(["W4", "W5", "W6", "W6#fee"])("%s 由用户决定", (id) => expect(find(wechat, id).status).toBe("待定"));
  it("手续费单独成行", () => expect(find(wechat, "W6#fee").amountCents).toBe(20));
  it("部分退款", () => {
    const bill = parseRows([WECHAT_HEADER,
      wx("P1", "商户消费", "店", "支出", 30, "已退款(￥12.50)"), wx("P2", "店-退款", "店", "收入", 12.5, "已退款")]);
    expect(find(bill, "P1").amountCents).toBe(1750);
    expect(find(bill, "P2").status).toBe("跳过");
  });
});

describe("去重和预览", () => {
  let n = 0;
  const importAll = (rows: ReturnType<typeof buildPreview>) => toEntries(rows, 1, () => `i${++n}`);

  it("同一份文件导入两次，第二次没有新增", () => {
    const first = importAll(buildPreview(wechat.rows, []));
    expect(first.map((e) => e.transactionId)).toEqual(["wechat:W1", "wechat:W7", "wechat:W8"]);
    const second = buildPreview(wechat.rows, first);
    expect(second.filter((r) => r.kind === "新增")).toEqual([]);
    expect(importAll(second)).toEqual([]);
  });

  it("手动记过的标为疑似重复，默认不选", () => {
    const row = buildPreview(alipay.rows, [entry({ amountCents: 2000, date: "2026-12-04" })])[0];
    expect(row).toMatchObject({ kind: "疑似重复", selected: false });
  });
  it("日期相差 2 天就不算", () => {
    expect(buildPreview(alipay.rows, [entry({ amountCents: 2000, date: "2026-12-03" })])[0].kind).toBe("新增");
  });
  it("一条手动记录只抵一行", () => {
    const bill = parseRows([ALIPAY_HEADER, ali("B1", "餐饮美食", "支出", "9.00"), ali("B2", "餐饮美食", "支出", "9.00")]);
    const kinds = buildPreview(bill.rows, [entry({ amountCents: 900, date: "2026-12-05" })]).map((r) => r.kind);
    expect(kinds).toEqual(["疑似重复", "新增"]);
  });
  it("异常默认不导入，用户勾选后才导入", () => {
    const rows = buildPreview(wechat.rows, []);
    const transfer = rows.find((r) => r.transactionId === "wechat:W5")!;
    expect(transfer).toMatchObject({ kind: "异常", selected: false });
    transfer.selected = true;
    expect(importAll(rows).some((e) => e.transactionId === "wechat:W5" && e.counted)).toBe(true);
  });
});

describe("文件格式", () => {
  it("头部和明细的换行符不同也能读全", async () => {
    const rows = await parseCsv(`导出信息：\r\n共2笔\r\n${ALIPAY_HEADER.join(",")}\n${ali("D1", "餐饮美食", "支出", "1.00").join(",")}\n${ali("D2", "餐饮美食", "支出", "2.00").join(",")}\n`);
    expect(parseRows(rows).rows.map((r) => r.amountCents)).toEqual([100, 200]);
  });
  it("没有明细时报错", () => expect(() => parseRows([ALIPAY_HEADER])).toThrow("没有读到"));
  it("缺列时报错，不猜", () => expect(() => parseRows([["交易时间", "金额"], ["2026-12-05", "1"]])).toThrow("缺少这些列"));
  it("不是账单时报错", () => expect(() => parseRows([["随便"]])).toThrow("没找到"));
  it("金额读不懂时停止", () => expect(() => parseRows([ALIPAY_HEADER, ali("C1", "餐饮美食", "支出", "abc")])).toThrow("金额无法识别"));
  it("GB18030 解码", () => expect(decodeCsv(new Uint8Array([0xd6, 0xa7, 0xb3, 0xf6]).buffer)).toBe("支出"));
});
