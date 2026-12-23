import { describe, expect, it, vi } from "vitest";
import { parseText } from "../src/parser";
import { chineseToNumber, findAmounts } from "../src/parser/amount";
import { extractDate } from "../src/parser/date";
import { parseByRules } from "../src/parser/rules";

const TODAY = "2026-12-22"; // 周二
const cents = (text: string) => findAmounts(text).map((a) => a.cents);

describe("金额", () => {
  it.each([
    ["三十五", 35], ["十五", 15], ["两百五", 250], ["两百零五", 205], ["一千二", 1200],
    ["一万二", 12000], ["三千五百", 3500], ["一百二十", 120],
  ])("中文数字 %s", (text, value) => expect(chineseToNumber(text)).toBe(value));

  it.each([
    ["早餐 8 块", [800]], ["三十五块五", [3550]], ["35块5", [3550]], ["12块50", [1250]],
    ["3块半", [350]], ["5毛", [50]], ["¥19.9", [1990]], ["1,200元", [120000]], ["1.2万", [1200000]],
    ["AA80", [8000]], ["午饭十五", [1500]], ["0.1元", [10]],
    ["年终奖 1 万", [1000000]], ["定金 3 千", [300000]], ["家具 1.2 w", [1200000]], ["押金2万5", [2500000]], ["旅费 3千2百", [320000]],
    ["装修 1 万 2 千", [1200000]], ["彩礼 8 万 8", [8800000]], ["首付 30万", [30000000]], ["苹果 2 千克 30", [3000]], ["买了 100 股 900", [90000]],
    ["点心 20 千层饼 15", [2000, 1500]], ["烟 30 万宝路", [3000]], ["鞋 300 百货大楼", [30000]],
  ])("识别 %s", (text, value) => expect(cents(text)).toEqual(value));

  it.each(["一起吃饭", "3个人吃饭", "买了2杯奶茶", "iPhone15", "双十一买衣服", "坐2路公交", "晚上8点"])(
    "不把 %s 里的数字当金额", (text) => expect(cents(text)).toEqual([]));

  it("金额后面跟着人数时不会混在一起", () => expect(cents("打车25块 2个人")).toEqual([2500]));
});

describe("日期", () => {
  it.each([
    ["昨天吃饭", "2026-12-21"], ["前天", "2026-12-20"], ["大前天", "2026-12-19"], ["昨晚打车", "2026-12-21"],
    ["上周五", "2026-12-18"], ["上周日", "2026-12-20"], ["周五", "2026-12-18"], ["周二", "2026-12-22"],
    ["这周一", "2026-12-21"], ["3天前", "2026-12-19"], ["12月3日", "2026-12-03"], ["12月25日", "2025-12-25"],
    ["15号", "2026-12-15"], ["25号", "2026-11-25"], ["上个月8号", "2026-11-08"], ["2026-12-01", "2026-12-01"],
  ])("%s", (text, date) => {
    const result = extractDate(text, TODAY);
    expect(result.date).toBe(date);
    expect(result.uncertain).toBe(false);
  });

  it("跨年时回到去年", () => expect(extractDate("上个月8号", "2026-01-05").date).toBe("2025-12-08"));
  it("没提日期", () => expect(extractDate("早餐", TODAY)).toMatchObject({ date: null, uncertain: false }));
  it.each(["月初", "明天", "上周末", "2月30日"])("%s 不确定", (t) => expect(extractDate(t, TODAY).uncertain).toBe(true));
  it("地铁 3 号线不是日期", () => expect(extractDate("坐3号线", TODAY).date).toBeNull());
});

describe("规则解析", () => {
  it("AA 只给一个金额时，就是我付的", () => {
    const result = parseByRules("昨天和同事吃饭 AA 80 元", TODAY);
    expect(result.confident).toBe(true);
    expect(result.drafts).toEqual([
      { amountCents: 8000, type: "支出", category: "餐饮", date: "2026-12-21", note: "和同事吃饭" },
    ]);
  });

  it.each(["早餐 8 块，打车 25", "早餐8块打车25", "早餐8块 打车25"])("一句多笔：%s", (text) => {
    const result = parseByRules(text, TODAY);
    expect(result.confident).toBe(true);
    expect(result.drafts.map((d) => [d.amountCents, d.category])).toEqual([[800, "餐饮"], [2500, "交通"]]);
  });

  it("后面的分句沿用前面的日期", () => {
    expect(parseByRules("昨天早餐 8 块，打车 25", TODAY).drafts.map((d) => d.date)).toEqual(["2026-12-21", "2026-12-21"]);
  });

  it("说明在前、金额在后一个分句", () => {
    const result = parseByRules("昨天和同事吃饭，AA 80", TODAY);
    expect(result).toMatchObject({ confident: true, drafts: [{ amountCents: 8000, date: "2026-12-21" }] });
  });

  it("收入", () => {
    expect(parseByRules("发工资 8000", TODAY).drafts[0]).toMatchObject({ type: "收入", category: "工资", amountCents: 800000 });
    expect(parseByRules("收到红包 200", TODAY).drafts[0]).toMatchObject({ type: "收入", category: "人情" });
  });

  it("红包要分清是收还是发", () => {
    expect(parseByRules("舅舅给我发了红包 100", TODAY).drafts[0].type).toBe("收入");
    expect(parseByRules("给侄子发红包 100", TODAY)).toMatchObject({ confident: true, drafts: [{ type: "支出" }] });
  });

  it.each([
    "4个人吃火锅一共320 AA", "红包 200", "酒店早餐 35", "买东西 50", "衣服退款 99", "早餐8块，打车25，一共33", "吃饭",
  ])("没把握时不逞强：%s", (text) => expect(parseByRules(text, TODAY).confident).toBe(false));

  it.each([
    ["昨天早餐 8 块", "2026-12-21", "早餐"], ["昨天晚饭 30", "2026-12-21", "晚饭"], ["昨天中午饭 20", "2026-12-21", "中午饭"],
    ["前天早点 5 块", "2026-12-20", "早点"], ["昨晚饭 30", "2026-12-21", "晚饭"], ["今天晚餐 40", "2026-12-22", "晚餐"],
    ["昨晚点外卖 30", "2026-12-21", "点外卖"], ["昨天早上咖啡 15", "2026-12-21", "咖啡"], ["今早奶茶 12", "2026-12-22", "奶茶"],
  ])("日期后面紧跟三餐时不吃字：%s", (text, date, note) => {
    expect(parseByRules(text, TODAY)).toMatchObject({ confident: true, drafts: [{ date, note, category: "餐饮" }] });
  });
  it("缺金额时保留空值，不编造", () => {
    expect(parseByRules("昨天打车", TODAY).drafts).toMatchObject([{ amountCents: null, category: "交通" }]);
  });
  it("无关内容不产生账单", () => expect(parseByRules("今天天气不错", TODAY).drafts).toEqual([]));
});

describe("混合解析", () => {
  const draft = { amountCents: 8000, type: "支出", category: "餐饮", date: TODAY, note: "火锅" } as const;

  it("规则有把握就不调模型，并直接入库", async () => {
    const fallback = vi.fn();
    const result = await parseText("早餐 8 块", TODAY, fallback);
    expect(fallback).not.toHaveBeenCalled();
    expect(result).toMatchObject({ parser: "规则", confirm: [] });
  });

  it("没有任何数字也不调模型", async () => {
    const fallback = vi.fn();
    expect((await parseText("昨天打车", TODAY, fallback)).confirm).toContain("缺少金额");
    expect(fallback).not.toHaveBeenCalled();
  });

  it("模型算出来的金额要用户确认", async () => {
    const result = await parseText("4个人吃火锅一共320 AA", TODAY, async () => ({ drafts: [draft], parser: "模型" }));
    expect(result).toMatchObject({ parser: "模型", confirm: ["金额是推算出来的"] });
  });

  it("模型给的日期和原文对不上时要确认", async () => {
    const result = await parseText("昨天买东西 80", TODAY, async () => ({ drafts: [draft], parser: "模型" }));
    expect(result.confirm).toContain("日期和原文对不上");
  });

  it("模型失败时退回规则结果，交给用户手动补", async () => {
    const result = await parseText("买东西 50", TODAY, async () => { throw new Error("模型繁忙"); });
    expect(result.message).toContain("模型繁忙");
    expect(result.drafts[0].amountCents).toBe(5000);
    expect(result.confirm.length).toBeGreaterThan(0);
  });

  it("超过 1000 元要确认，正好 1000 不用", async () => {
    expect((await parseText("发工资 8000", TODAY, null)).confirm).toEqual(["金额超过 1000 元"]);
    expect((await parseText("房租 1000", TODAY, null)).confirm).toEqual([]);
  });
});
