import { describe, expect, it } from "vitest";
import { parseBackup, toBackupJson } from "../src/db/backup";
import { demoEntries, demoPlan } from "../src/demo/data";
import {
  budgetStatus, dueBills, frequentBills, handledBefore, isBudget, isFixedBill, lastDue, mergeFixed, type FixedBill,
} from "../src/plan";
import { entry } from "./helpers";

const TODAY = "2026-12-22";
const rent = (overrides: Partial<FixedBill> = {}): FixedBill =>
  ({ id: "rent", note: "房租", category: "居住", amountCents: 150000, day: 5, handled: "2026-11", ...overrides });

describe("预算", () => {
  const list = [
    entry({ amountCents: 100000, date: "2026-12-01" }),
    entry({ amountCents: 20000, date: "2026-12-22", category: "交通" }),
    entry({ amountCents: 99900, date: "2026-11-30" }),
    entry({ amountCents: 50000, date: "2026-12-10", counted: false }),
    entry({ amountCents: 700000, date: "2026-12-10", type: "收入", category: "工资" }),
  ];

  it("只算本月、计入收支的支出；剩余天数含今天", () => {
    const status = budgetStatus({ total: 300000, categories: { 餐饮: 80000, 娱乐: 10000 } }, list, TODAY)!;
    expect(status.total).toEqual({ limit: 300000, spent: 120000, left: 180000 });
    expect(status.daysLeft).toBe(10);
    expect(status.perDay).toBe(18000);
    expect(status.categories.map((c) => [c.category, c.left])).toEqual([["餐饮", -20000], ["娱乐", 10000]]);
  });
  it("超支时每天可用是 0，最后一天算 1 天", () => {
    expect(budgetStatus({ total: 100000, categories: {} }, list, TODAY)!.perDay).toBe(0);
    const last = budgetStatus({ total: 130000, categories: {} }, list, "2026-12-31")!;
    expect([last.daysLeft, last.perDay]).toEqual([1, 10000]);
  });
  it("没设置就不显示", () => {
    expect(budgetStatus(null, list, TODAY)).toBeNull();
    expect(budgetStatus({ total: null, categories: {} }, list, TODAY)).toBeNull();
  });
});

describe("固定支出", () => {
  it.each([
    [5, "2026-12-22", "2026-12-05"], [22, "2026-12-22", "2026-12-22"], [25, "2026-12-22", "2026-11-25"],
    [31, "2026-12-22", "2026-11-30"], [31, "2027-02-28", "2027-02-28"], [30, "2027-01-02", "2026-12-30"], [31, "2028-02-29", "2028-02-29"],
  ])("每月 %i 号，在 %s 看最近到期是 %s", (day, today, due) => expect(lastDue(day, today)).toBe(due));

  it("到期才提醒，处理过就不再提醒，下个月再提醒", () => {
    expect(dueBills([rent()], [], "2026-12-04")).toEqual([]);
    expect(dueBills([rent()], [], TODAY).map((d) => d.date)).toEqual(["2026-12-05"]);
    expect(dueBills([rent({ handled: "2026-12" })], [], TODAY)).toEqual([]);
    expect(dueBills([rent({ handled: "2026-12" })], [], "2027-01-05").map((d) => d.date)).toEqual(["2027-01-05"]);
  });
  it("好几个月没打开，只提醒最近一次", () => {
    expect(dueBills([rent({ handled: "2026-08" })], [], TODAY)).toHaveLength(1);
  });
  it("新加的：已经过了的那天不补提醒，今天到期的今天就提醒", () => {
    expect(dueBills([rent({ handled: handledBefore(5, TODAY) })], [], TODAY)).toEqual([]);
    expect(dueBills([rent({ day: 22, handled: handledBefore(22, TODAY) })], [], TODAY)).toHaveLength(1);
    expect(dueBills([rent({ day: 25, handled: handledBefore(25, TODAY) })], [], "2026-12-25")).toHaveLength(1);
  });
  it("附近有同样金额的支出，提示可能记过", () => {
    const near = entry({ amountCents: 150000, date: "2026-12-03" });
    expect(dueBills([rent()], [near], TODAY)[0].maybeRecorded).toBe(true);
    expect(dueBills([rent()], [{ ...near, date: "2026-11-05" }], TODAY)[0].maybeRecorded).toBe(false);
  });
  it("合并备份时，以处理得更晚的为准", () => {
    const merged = mergeFixed([rent({ handled: "2026-12" })], [rent({ handled: "2026-10" }), rent({ id: "b" })]);
    expect(merged.map((f) => [f.id, f.handled])).toEqual([["rent", "2026-12"], ["b", "2026-11"]]);
    expect(mergeFixed([rent()], [rent({ handled: "2026-12" })])[0].handled).toBe("2026-12");
  });
});

describe("常用账单", () => {
  const breakfast = (date: string, amountCents: number) => entry({ note: "早餐", date, amountCents });

  it("记过 3 次以上才算，金额取最常见的", () => {
    const list = [breakfast("2026-12-20", 1200), breakfast("2026-12-19", 800), breakfast("2026-12-18", 800),
      entry({ note: "奶茶", date: "2026-12-18" }), entry({ note: "奶茶", date: "2026-12-19" })];
    expect(frequentBills(list, TODAY)).toEqual([{ note: "早餐", category: "餐饮", type: "支出", amountCents: 800 }]);
  });
  it("次数一样多时取最近的金额", () => {
    const list = [breakfast("2026-12-18", 700), breakfast("2026-12-20", 900), breakfast("2026-12-19", 800)];
    expect(frequentBills(list, TODAY)[0].amountCents).toBe(900);
  });
  it("不算导入的、太久以前的、没有备注的、不计入收支的", () => {
    const days = ["2026-12-18", "2026-12-19", "2026-12-20"];
    const list = [
      ...days.map((date) => entry({ note: "导入的", date, source: "导入" })),
      ...["2026-11-01", "2026-11-02", "2026-11-03"].map((date) => entry({ note: "以前的", date })),
      ...days.map((date) => entry({ note: "", date })),
      ...days.map((date) => entry({ note: "不计入", date, counted: false })),
    ];
    expect(frequentBills(list, TODAY)).toEqual([]);
  });
  it("每周存一次钱也算常用，虽然不计入收支", () => {
    const list = ["2026-12-04", "2026-12-11", "2026-12-18"].map((date) => entry({ note: "存钱", category: "其他", amountCents: 10000, date, counted: false }));
    expect(frequentBills(list, TODAY)).toEqual([{ note: "存钱", category: "其他", type: "支出", amountCents: 10000 }]);
  });
});

describe("备份与演示数据", () => {
  const plan = { budget: { total: 300000, categories: { 餐饮: 80000 } }, fixed: [rent()], noSpend: [] };

  it("预算和固定支出能备份、能恢复", () => {
    const back = parseBackup(toBackupJson([], [], 1, plan));
    expect([back.budget, back.fixed]).toEqual([plan.budget, plan.fixed]);
  });
  it("旧备份里没有这些内容，照样能恢复", () => {
    const back = parseBackup('{"app":"wangwang-ledger","version":1,"entries":[]}');
    expect([back.budget, back.fixed, back.noSpend]).toEqual([null, [], []]);
  });
  it.each([
    ["预算是负数", { budget: { total: -1, categories: {} } }], ["没有的分类", { budget: { total: null, categories: { 宠物: 100 } } }],
    ["日期不对", { fixedBills: [rent({ day: 32 })] }], ["不是列表", { fixedBills: "x" }],
  ])("内容不对就整份拒绝：%s", (_, extra) => {
    expect(() => parseBackup(JSON.stringify({ app: "wangwang-ledger", version: 1, entries: [], ...extra }))).toThrow();
  });
  it("演示数据合法，并且当天有一条提醒", () => {
    for (const today of [TODAY, "2027-01-01", "2027-01-31", "2027-02-28", "2027-03-10"]) {
      const { budget, fixed } = demoPlan(today);
      expect(isBudget(budget) && fixed.every(isFixedBill)).toBe(true);
      expect(dueBills(fixed, demoEntries(today, 1), today).map((d) => d.bill.note)).toEqual(["视频会员"]);
    }
  });
});
