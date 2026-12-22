import { describe, expect, it } from "vitest";
import { buildInsights, comparisonRange, findUnusual } from "../src/stats/insights";
import { presetRange } from "../src/stats/summary";
import { entry } from "./helpers";

const TODAY = "2026-12-22";
const month = presetRange("本月", TODAY, []);

describe("对比区间", () => {
  it("本月没过完，只比上月同样的天数", () => {
    expect(comparisonRange("本月", month, TODAY)).toEqual({
      current: { from: "2026-12-01", to: TODAY }, previous: { from: "2026-11-01", to: "2026-11-22" }, partial: true,
    });
  });
  it("上月没有 31 号时，取上月最后一天", () => {
    const march = presetRange("本月", "2026-03-31", []);
    expect(comparisonRange("本月", march, "2026-03-31")?.previous).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
  it("上月整月对前月整月，跨年也对", () => {
    const range = presetRange("上月", "2026-01-10", []);
    expect(comparisonRange("上月", range, "2026-01-10")?.previous).toEqual({ from: "2025-11-01", to: "2025-11-30" });
  });
  it("今年对去年同期，闰日取 28 日", () => {
    const range = presetRange("今年", "2028-02-29", []);
    expect(comparisonRange("今年", range, "2028-02-29")?.previous).toEqual({ from: "2027-01-01", to: "2027-02-28" });
  });
  it("近 30 天和自定义，对紧挨着的前一段", () => {
    const range = presetRange("近30天", TODAY, []);
    expect(comparisonRange("近30天", range, TODAY)?.previous).toEqual({ from: "2026-10-24", to: "2026-11-22" });
    expect(comparisonRange("自定义", { from: "2026-12-08", to: "2026-12-14" }, TODAY)?.previous)
      .toEqual({ from: "2026-12-01", to: "2026-12-07" });
  });
  it("全部时间、还没到的日期，不对比", () => {
    expect(comparisonRange("全部", month, TODAY)).toBeNull();
    expect(comparisonRange("自定义", { from: "2027-01-01", to: "2027-01-31" }, TODAY)).toBeNull();
  });
});

describe("看板结论", () => {
  const history = [
    entry({ date: "2026-10-30", amountCents: 100 }),
    entry({ date: "2026-11-05", amountCents: 10000, category: "餐饮" }),
    entry({ date: "2026-11-06", amountCents: 5000, category: "交通" }),
    entry({ date: "2026-11-25", amountCents: 99999, category: "购物" }), // 上月同期之后，不参与对比
  ];
  it("算出变化和主要来源", () => {
    const list = [...history,
      entry({ date: "2026-12-02", amountCents: 28000, category: "餐饮" }),
      entry({ date: "2026-12-03", amountCents: 3000, category: "交通" }),
      entry({ date: "2026-12-04", amountCents: 50000, category: "购物", counted: false })];
    expect(buildInsights(list, "本月", month, "支出", TODAY)).toMatchObject({
      currentCents: 31000, previousCents: 15000, driver: { category: "餐饮", diffCents: 18000 }, reason: null,
    });
  });
  it("支出减少时，来源是减少最多的分类", () => {
    const list = [...history, entry({ date: "2026-12-02", amountCents: 6000, category: "交通" })];
    expect(buildInsights(list, "本月", month, "支出", TODAY).driver).toEqual({ category: "餐饮", diffCents: -10000 });
  });
  it("没有变化时不说来源", () => {
    const list = [...history, entry({ date: "2026-12-02", amountCents: 15000 })];
    expect(buildInsights(list, "本月", month, "支出", TODAY).driver).toBeNull();
  });
  it("上一期没记或没记全，就不对比", () => {
    const started = (date: string) => buildInsights([entry({ date })], "本月", month, "支出", TODAY);
    expect(started("2026-12-01").reason).toContain("还没有开始记账");
    expect(started("2026-11-10").reason).toContain("2026-11-10 才开始记账");
    expect(started("2026-11-01").reason).toBeNull();
  });
});

describe("异常大额", () => {
  const usual = [2000, 2200, 1800, 2500, 2000].map((amountCents, i) => entry({ amountCents, date: `2026-12-0${i + 1}` }));
  it("比平时单笔的中位数大 3 倍以上才算", () => {
    const big = entry({ amountCents: 32000, date: "2026-12-10" });
    expect(findUnusual([...usual, big], month, "支出")).toEqual([{ entry: big, medianCents: 2000, times: 16 }]);
    expect(findUnusual([...usual, entry({ amountCents: 5900, date: "2026-12-10" })], month, "支出")).toEqual([]);
  });
  it("以前有过差不多的金额，就不算异常", () => {
    const dinner = (date: string, amountCents = 8600) => entry({ amountCents, date });
    const first = dinner("2026-12-08");
    expect(findUnusual([...usual, first, dinner("2026-12-20")], month, "支出").map((u) => u.entry)).toEqual([first]);
  });
  it("历史太少、金额太小、不计入收支的，都不提醒", () => {
    const at = (amountCents: number, more = {}) => entry({ amountCents, date: "2026-12-10", ...more });
    expect(findUnusual([...usual.slice(0, 4), at(32000)], month, "支出")).toEqual([]);
    expect(findUnusual([...usual.map((e) => ({ ...e, amountCents: 200 })), at(900)], month, "支出")).toEqual([]);
    expect(findUnusual([...usual, at(32000, { counted: false })], month, "支出")).toEqual([]);
  });
});
