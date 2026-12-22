import { describe, expect, it, vi } from "vitest";
import { EMPTY_QUERY, looksLikeQuestion, parseQueryByRules, understand, type Query } from "../src/query/parse";
import { periodRange, runQuery } from "../src/query/run";
import { entry } from "./helpers";

const TODAY = "2026-12-22"; // 星期二
const LEDGER = [
  entry({ note: "打车", category: "交通", amountCents: 3000, date: "2026-12-20" }),
  entry({ note: "地铁", category: "交通", amountCents: 500, date: "2026-12-21" }),
  entry({ note: "火锅", category: "餐饮", amountCents: 10000, date: "2026-12-21" }),
  entry({ note: "午饭", category: "餐饮", amountCents: 2000, date: "2026-11-05" }),
  entry({ note: "收款", merchant: "虚构小店", category: "餐饮", amountCents: 1500, date: "2026-11-06" }),
  entry({ note: "工资", category: "工资", type: "收入", amountCents: 500000, date: "2026-12-10" }),
  entry({ note: "不计入的", category: "购物", amountCents: 99900, date: "2026-12-10", counted: false }),
];
const parse = (text: string) => parseQueryByRules(text, TODAY, LEDGER);

describe("分清提问和记账", () => {
  it.each(["上个月吃饭花了多少", "这个月打车几次", "今年最贵的一笔", "钱都花在哪了", "本月结余", "查一下上周的明细", "超过100元的有哪些"])(
    "提问：%s", (text) => expect(looksLikeQuestion(text)).toBe(true));
  it.each(["早餐 8 块", "昨天和同事吃饭 AA 80 元", "查血 80", "统计学教材 45", "打印明细 2 元", "昨天打车", "买了个最大的蛋糕 80", "发工资 8000"])(
    "记账：%s", (text) => expect(looksLikeQuestion(text)).toBe(false));
});

describe("规则理解问题", () => {
  it.each<[string, Partial<Query>]>([
    ["上个月吃饭花了多少", { period: "上月", category: "餐饮" }],
    ["这个月打车花了多少钱？", { period: "本月", keyword: "打车" }],
    ["本月交通一共多少", { period: "本月", category: "交通" }],
    ["餐饮花了多少", { period: "未提到", category: "餐饮" }],
    ["昨天花了多少", { period: "指定日期", from: "2026-12-21", to: "2026-12-21" }],
    ["上周三花了多少", { period: "指定日期", from: "2026-12-16", to: "2026-12-16" }],
    ["上周花了多少", { period: "上周" }],
    ["11月花了多少", { period: "指定日期", from: "2026-11-01", to: "2026-11-30" }],
    ["去年十二月份花了多少", { period: "指定日期", from: "2025-12-01", to: "2025-12-31" }],
    ["12月5日花了多少", { period: "指定日期", from: "2026-12-05", to: "2026-12-05" }],
    ["最近7天花了多少", { period: "近几天", days: 7 }],
    ["近三个月收入多少", { period: "近几天", days: 90, type: "收入" }],
    ["今年工资多少", { period: "今年", category: "工资", type: "收入" }],
    ["这个月打车几次", { metric: "笔数", period: "本月", keyword: "打车" }],
    ["今年最贵的一笔是什么", { metric: "最大一笔", period: "今年" }],
    ["这个月平均每天花多少", { metric: "日均", period: "本月" }],
    ["这个月钱都花在哪了", { metric: "分类排行", period: "本月" }],
    ["本月结余多少", { metric: "结余", period: "本月" }],
    ["这个月超过50元的有哪些", { metric: "明细", period: "本月", minCents: 5000, minExclusive: true }],
    ["虚构小店花了多少", { keyword: "虚构小店" }],
  ])("%s", (text, expected) => {
    expect(parse(text)).toEqual({ query: { ...EMPTY_QUERY, ...expected }, confident: true });
  });
  it.each(["不算火锅，这个月吃饭花了多少", "这个月比上个月多花了多少", "打车和地铁一共多少", "上个月和同事聚会多少钱", "12月1日到12月5日花了多少", "量子力学花了多少"])(
    "没把握：%s", (text) => expect(parse(text).confident).toBe(false));
});

describe("日期由程序计算", () => {
  const range = (q: Partial<Query>, today = TODAY) => periodRange({ ...EMPTY_QUERY, ...q }, today, LEDGER);
  it("周、月、年", () => {
    expect(range({ period: "本周" })).toEqual({ from: "2026-12-21", to: "2026-12-27" });
    expect(range({ period: "上周" })).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(range({ period: "上月" }, "2026-01-31")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(range({ period: "去年" })).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(range({ period: "近几天", days: 7 })).toEqual({ from: "2026-12-16", to: TODAY });
  });
  it("周日属于刚过去的这一周", () =>
    expect(range({ period: "本周" }, "2026-12-27")).toEqual({ from: "2026-12-21", to: "2026-12-27" }));
});

describe("计算结果", () => {
  const run = (q: Partial<Query>) => runQuery({ ...EMPTY_QUERY, ...q }, LEDGER, TODAY);
  it("合计只含计入收支的账单", () => {
    expect(run({}).totalCents).toBe(13500);
    expect(run({ period: "上月", category: "餐饮" })).toMatchObject({ totalCents: 3500, entries: { length: 2 } });
  });
  it("关键词查备注和商户，不查原文", () => {
    expect(run({ period: "全部", keyword: "虚构小店" }).totalCents).toBe(1500);
    const both = ["早餐", "打车"].map((note) => entry({ note, rawText: "早餐 8 块，打车 25", date: TODAY }));
    expect(runQuery({ ...EMPTY_QUERY, keyword: "打车" }, both, TODAY).entries).toHaveLength(1);
  });
  it("“超过”不含本数，“以上”含本数", () => {
    expect(run({ minCents: 3000, minExclusive: true }).entries).toHaveLength(1);
    expect(run({ minCents: 3000 }).entries).toHaveLength(2);
  });
  it("最大一笔、结余、排行、日均天数", () => {
    expect(run({ metric: "最大一笔" }).entries[0].note).toBe("火锅");
    expect(run({ metric: "结余" }).balance).toEqual({ income: 500000, expense: 13500, balance: 486500 });
    expect(run({ metric: "分类排行" }).ranking.map((r) => r.category)).toEqual(["餐饮", "交通"]);
    expect(run({ metric: "日均" }).days).toBe(22);
  });
  it("查询条件如实列出", () => {
    expect(run({ category: "餐饮", minCents: 5000, minExclusive: true }).conditions).toEqual([
      "时间：2026-12-01 至 2026-12-31（没说时间，默认本月）", "收支：支出", "分类：餐饮", "单笔超过 50 元"]);
  });
  it("没有账单时是 0，不编造", () => expect(runQuery(EMPTY_QUERY, [], TODAY)).toMatchObject({ totalCents: 0, entries: [], ranking: [] }));
});

describe("规则与大模型分工", () => {
  it("简单问题不调用模型，复杂问题才调用", async () => {
    const fallback = vi.fn().mockResolvedValue({ ...EMPTY_QUERY, category: "餐饮" });
    expect((await understand("上个月吃饭花了多少", TODAY, LEDGER, fallback)).by).toBe("规则");
    expect(fallback).not.toHaveBeenCalled();
    expect((await understand("上个月和同事聚会多少钱", TODAY, LEDGER, fallback)).by).toBe("模型");
    expect(fallback).toHaveBeenCalledWith("上个月和同事聚会多少钱", TODAY); // 只发送问题，不带账单
  });
  it("没有模型时说没看懂，不给错误答案", async () =>
    expect(understand("不算火锅这个月花了多少", TODAY, LEDGER, null)).rejects.toThrow("没看懂"));
});
