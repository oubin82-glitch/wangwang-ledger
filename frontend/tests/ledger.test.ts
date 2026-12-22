import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { mergeBackup, needsBackup, parseBackup, toBackupJson, toCsv } from "../src/db/backup";
import { Ledger } from "../src/db/store";
import { byCategory, inRange, presetRange, totals, trend } from "../src/stats/summary";
import { usageStats } from "../src/stats/usage";
import { entry } from "./helpers";

const DAY = 86400000;

describe("本地存储", () => {
  it("增删改查，且演示账本与我的账本互不影响", async () => {
    const mine = await Ledger.open("mine");
    const demo = await Ledger.open("demo");
    const a = entry({ date: "2026-12-01" });
    const b = entry({ date: "2026-12-02" });
    await mine.put([a, b]);
    expect((await mine.all()).map((e) => e.id)).toEqual([b.id, a.id]);
    expect(await demo.all()).toEqual([]);
    await mine.put([{ ...a, note: "改过" }]);
    expect((await mine.all())[1].note).toBe("改过");
    await mine.remove([a.id, b.id]);
    expect(await mine.all()).toEqual([]);
  });

  it("交易单号重复时整批都不写入", async () => {
    const ledger = await Ledger.open("mine");
    await ledger.put([entry({ transactionId: "x" })]);
    await expect(ledger.put([entry(), entry({ transactionId: "x" })])).rejects.toBeTruthy();
    expect(await ledger.all()).toHaveLength(1);
  });
});

describe("统计", () => {
  const list = [
    entry({ amountCents: 10, date: "2026-12-01" }),
    entry({ amountCents: 20, date: "2026-12-31", category: "交通" }),
    entry({ amountCents: 500, date: "2026-12-31", type: "收入", category: "工资" }),
    entry({ amountCents: 999, date: "2026-12-31", counted: false }),
    entry({ amountCents: 70, date: "2026-11-30" }),
  ];
  const december = presetRange("本月", "2026-12-22", list);

  it("时间范围", () => {
    expect(december).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presetRange("上月", "2026-01-05", [])).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(presetRange("本月", "2028-02-10", []).to).toBe("2028-02-29");
    expect(presetRange("近30天", "2026-12-30", [])).toEqual({ from: "2026-12-01", to: "2026-12-30" });
  });
  it("收支结余不含“不计入”的账单", () => {
    expect(totals(inRange(list, december))).toEqual({ income: 500, expense: 30, balance: 470 });
  });
  it("分类占比", () => {
    const result = byCategory(inRange(list, december), "支出");
    expect(result.map((r) => r.category)).toEqual(["交通", "餐饮"]);
    expect(result.reduce((sum, r) => sum + r.share, 0)).toBeCloseTo(1);
  });
  it("趋势补齐空白日期", () => {
    const days = trend(list, december, "日");
    expect(days).toHaveLength(31);
    expect(days[1]).toEqual({ label: "2026-12-02", income: 0, expense: 0 });
    expect(trend(list, { from: "2026-11-01", to: "2026-12-31" }, "月").map((p) => p.expense)).toEqual([70, 30]);
  });
});

describe("使用统计", () => {
  it("没有数据时不编造", () => {
    expect(usageStats([])).toEqual({ total: 0, activeDays: 0, longestStreak: 0, averageInputMs: null, editedRate: null });
  });
  it("天数、连续天数、耗时和修改比例", () => {
    const at = (day: number) => new Date(2026, 11, day, 12).getTime();
    const stats = usageStats([
      entry({ createdAt: at(1), source: "一句话", inputMs: 2000 }),
      entry({ createdAt: at(1), source: "一句话", inputMs: 4000, edited: true }),
      entry({ createdAt: at(3), inputMs: 3600000 }),
      entry({ createdAt: at(4), source: "导入" }),
      entry({ createdAt: at(5) }),
    ]);
    expect(stats).toEqual({ total: 5, activeDays: 4, longestStreak: 3, averageInputMs: 3000, editedRate: 0.5 });
  });
});

describe("备份", () => {
  it("导出再读回，内容一致", () => {
    const list = [entry(), entry({ transactionId: "wechat:1" })];
    expect(parseBackup(toBackupJson(list, [], 1))).toEqual({ entries: list, rules: [], budget: null, fixed: [] });
  });
  it.each([
    ["不是 JSON", "xx"], ["别的应用", '{"app":"other","version":1,"entries":[]}'],
    ["内容损坏", JSON.stringify({ app: "wangwang-ledger", version: 1, entries: [{ id: "1", amountCents: -1 }] })],
  ])("拒绝：%s", (_, text) => expect(() => parseBackup(text)).toThrow());

  it("合并时以最后修改的为准，不产生重复", () => {
    const old = entry({ updatedAt: 1, note: "旧" });
    const imported = entry({ transactionId: "wechat:9" });
    const { toWrite, skipped } = mergeBackup([old, imported], [
      { ...old, updatedAt: 2, note: "新" }, { ...imported, id: "另一台设备导入的" }, entry({ id: "新增" }),
    ]);
    expect(toWrite.map((e) => e.note)).toEqual(["新", "测试"]);
    expect(skipped).toBe(1);
  });

  it("超过 7 天，或攒了 20 笔没备份，才提醒", () => {
    const list = [entry({ createdAt: 0, updatedAt: 0 })];
    expect(needsBackup([], undefined, 99 * DAY)).toBe(0);
    expect(needsBackup(list, undefined, 7 * DAY)).toBe(0);
    expect(needsBackup(list, undefined, 8 * DAY)).toBe(1);
    expect(needsBackup(list, 1 * DAY, 99 * DAY)).toBe(0); // 备份后没有新账
    expect(needsBackup([...list, entry({ createdAt: 2 * DAY, updatedAt: 2 * DAY })], 1 * DAY, 9 * DAY)).toBe(1);
    const many = Array.from({ length: 20 }, () => entry({ createdAt: 5, updatedAt: 5 }));
    expect(needsBackup(many, undefined, 10)).toBe(20);
    expect(needsBackup(many.slice(1), undefined, 10)).toBe(0);
  });

  it("CSV 带 BOM，特殊字符和公式都安全", () => {
    const csv = toCsv([entry({ note: '面,"加蛋"' }), entry({ note: "=1+1" })]);
    expect(csv.startsWith("\ufeff日期,")).toBe(true);
    expect(csv).toContain('"面,""加蛋"""');
    expect(csv).toContain(",'=1+1,");
  });
});
