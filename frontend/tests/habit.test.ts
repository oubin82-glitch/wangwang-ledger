import { describe, expect, it } from "vitest";
import { parseBackup, toBackupJson } from "../src/db/backup";
import { demoEntries } from "../src/demo/data";
import { onlyNeedsCategory, parseText } from "../src/parser";
import { dayName, dayTitle, extractDate } from "../src/parser/date";
import { longestStreak, missedDays, noSpendDay, streak } from "../src/stats/habit";
import { filterEntries } from "../src/ui/list";
import { savedText } from "../src/ui/saved";
import type { Entry } from "../src/types";
import { entry } from "./helpers";

const TODAY = "2026-12-23"; // 周三
const at = (day: number) => new Date(2026, 11, day, 12).getTime();
/** 当天就记的账 */
const on = (day: number, overrides: Partial<Entry> = {}) => entry({ date: `2026-12-${String(day).padStart(2, "0")}`, createdAt: at(day), ...overrides });

describe("漏记的日子", () => {
  it("从近到远列出来，不含今天", () => {
    expect(missedDays([on(18), on(20)], [], TODAY)).toEqual(["2026-12-22", "2026-12-21", "2026-12-19"]);
  });
  it("标了没花钱、后来补上的都不算", () => {
    const list = [on(20), on(22, { date: "2026-12-21" })];
    expect(missedDays(list, ["2026-12-22"], TODAY)).toEqual([]);
  });
  it("开始用之前的日子不算，哪怕导入了更早的账单", () => {
    const imported = ["2026-11-01", "2026-12-01"].map((date) => entry({ date, createdAt: at(22), source: "导入" }));
    expect(missedDays(imported, [], TODAY)).toEqual(["2026-12-22"]);
    expect(missedDays([on(23)], [], TODAY)).toEqual([]);
    expect(missedDays([], [], TODAY)).toEqual([]);
  });
  it("只看最近 7 天", () => {
    expect(missedDays([on(1)], [], TODAY)).toHaveLength(7);
  });
  it("演示账本只空着前天，打开就能看到提醒", () => {
    expect(missedDays(demoEntries(TODAY, at(23)), [], TODAY)).toEqual(["2026-12-21"]);
  });
});

describe("连续天数", () => {
  it("今天还没记不算断", () => {
    expect(streak([on(20), on(21), on(22)], [], TODAY)).toEqual({ days: 3, doneToday: false });
    expect(streak([on(21), on(22), on(23)], [], TODAY)).toEqual({ days: 3, doneToday: true });
    expect(streak([on(20), on(21)], [], TODAY)).toEqual({ days: 0, doneToday: false });
    expect(streak([], [], TODAY)).toEqual({ days: 0, doneToday: false });
  });
  it("补上漏掉的那天，就接上了；没花钱的日子也算", () => {
    const list = [on(20), on(22), on(23)];
    expect(streak(list, [], TODAY).days).toBe(2);
    expect(streak([...list, on(23, { date: "2026-12-21" })], [], TODAY).days).toBe(4);
    expect(streak(list, ["2026-12-21"], TODAY).days).toBe(4);
  });
  it("导入的旧账、记到以后的账不算", () => {
    const old = ["2026-12-19", "2026-12-20", "2026-12-21"].map((date) => entry({ date, createdAt: at(22), source: "导入" }));
    expect(streak([...old, on(22), on(23), on(23, { date: "2026-12-24" })], [], TODAY).days).toBe(2);
  });
  it("最长连续", () => {
    expect(longestStreak([on(1), on(3), on(4), on(5), on(5), on(23)], ["2026-12-06"], TODAY)).toBe(4);
    expect(longestStreak([], [], TODAY)).toBe(0);
  });
});

describe("“没花钱”", () => {
  it.each([
    ["今天没花钱", "2026-12-23"], ["没花钱", "2026-12-23"], ["昨天没花钱。", "2026-12-22"], ["昨天没有花钱", "2026-12-22"], ["前天在家，没花钱", "2026-12-21"],
    ["昨天一分钱没花", "2026-12-22"], ["昨天一分都没花", "2026-12-22"], ["12月20日没消费", "2026-12-20"], ["今天零支出", "2026-12-23"], ["周一没花钱", "2026-12-21"],
    ["今天没出门，没花钱", "2026-12-23"], ["昨天一整天都没花钱", "2026-12-22"],
  ])("%s", (text, day) => expect(noSpendDay(text, TODAY)).toBe(day));
  it.each(["午饭没花钱", "昨天打车没花钱", "昨天没花钱买菜，打车15", "昨天花了一分钱", "没花多少钱，20", "上个月没花钱", "明天没花钱", "这几天没花钱", "午饭 20"])("不是这个意思：%s", (text) =>
    expect(noSpendDay(text, TODAY)).toBeNull());
  it("能备份和恢复，内容不对就拒绝", () => {
    const plan = { budget: null, fixed: [], noSpend: ["2026-12-20"] };
    expect(parseBackup(toBackupJson([], [], 1, plan)).noSpend).toEqual(["2026-12-20"]);
    const broken = (noSpend: unknown) => () => parseBackup(JSON.stringify({ app: "wangwang-ledger", version: 1, entries: [], noSpend }));
    for (const value of ["2026-12-20", ["2026-02-30"], [1]]) expect(broken(value)).toThrow();
  });
});

describe("日期写法", () => {
  it("列表标题", () => {
    expect(dayTitle("2026-12-23", TODAY)).toBe("今天 12月23日 周三");
    expect(dayTitle("2026-12-20", TODAY)).toBe("12月20日 周日");
    expect(dayTitle("2025-12-31", TODAY)).toBe("2025年12月31日 周三");
  });
  it.each(["2026-12-23", "2026-12-22", "2026-12-21", "2026-12-20", "2026-11-30", "2025-12-31"])("写出来的日期，记账时认得回来：%s", (date) => {
    expect(extractDate(`${dayName(date, TODAY)}午饭 20`, TODAY).date).toBe(date);
  });
});

describe("记完的提示", () => {
  const save = (...list: Partial<Entry>[]) => savedText(list.map((e) => entry({ date: TODAY, ...e })), TODAY);
  it("一笔：写清楚记了什么、记到哪天", () => {
    expect(save({ note: "热干面", amountCents: 600 })).toBe("已记：热干面 6.00 元 · 餐饮");
    expect(save({ note: "热干面", amountCents: 600, date: "2026-12-22" })).toBe("已记到昨天：热干面 6.00 元 · 餐饮");
    expect(save({ note: "发工资", amountCents: 800000, type: "收入", category: "工资" })).toBe("已记：发工资 +8,000.00 元 · 工资");
    expect(save({ note: "", amountCents: 600 })).toBe("已记：餐饮 6.00 元");
    expect(save({ note: "和大学同学在学校门口那家店吃饭", amountCents: 600 })).toBe("已记：和大学同学在学校门口那家… 6.00 元 · 餐饮");
  });
  it("多笔：给合计", () => {
    expect(save({ amountCents: 800 }, { amountCents: 2500 })).toBe("已记 2 笔，支出 33.00 元");
    expect(save({ date: "2026-12-22" }, { date: "2026-12-22" })).toBe("已记到昨天 2 笔，支出 20.00 元");
    expect(save({ date: "2026-12-22" }, { type: "收入", amountCents: 5000 })).toBe("已记 2 笔，支出 10.00 元，收入 50.00 元（昨天、今天）");
  });
});

describe("只差分类时，点一下图标就能记", () => {
  const needs = async (text: string) => onlyNeedsCategory(await parseText(text, TODAY, null));
  it.each(["蓝胖子 6", "昨天蓝胖子 6", "蓝胖子 6，红胖子 8"])("%s", async (text) => expect(await needs(text)).toBe(true));
  it.each(["早餐 8", "昨天蓝胖子", "蓝胖子", "前几天蓝胖子 6", "4个人吃火锅一共320，AA"])("还差别的，或者什么都不差：%s", async (text) =>
    expect(await needs(text)).toBe(false));
});

it("账单页能按收支筛选", () => {
  const list = [entry({ note: "花" }), entry({ note: "赚", type: "收入" })];
  const find = (type?: string) => filterEntries(list, { from: "", to: "", category: "", keyword: "", type }).map((e) => e.note);
  expect([find("支出"), find("收入"), find(""), find()]).toEqual([["花"], ["赚"], ["花", "赚"], ["花", "赚"]]);
});
