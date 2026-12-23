import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { parseBackup, toBackupJson } from "../src/db/backup";
import { Ledger } from "../src/db/store";
import { buildPreview, toEntries } from "../src/importer";
import type { BillRow } from "../src/importer/table";
import { forget, learn, mergeRules, recall, similarEntries, toKeyword, type CategoryRule } from "../src/memory";
import { parseText } from "../src/parser";
import type { Category, TxType } from "../src/types";
import { entry } from "./helpers";

const TODAY = "2026-12-22";
const rule = (keyword: string, category: Category, type: TxType = "支出", updatedAt = 1): CategoryRule =>
  ({ keyword, category, type, updatedAt });

describe("提取关键词", () => {
  it.each([
    ["中午吃麻辣烫", "麻辣烫"], ["买了包抽纸", "抽纸"], ["吃了包子", "包子"], ["今天下午去剪头发", "剪头发"],
    ["测试小店", "测试小店"], ["ABC  Shop", "abc shop"], ["晚上", "晚上"], ["买菜", "买菜"],
  ])("%s → %s", (text, keyword) => expect(toKeyword(text)).toBe(keyword));
});

describe("分类记忆", () => {
  it("记住、覆盖、删除", () => {
    const first = learn([], "中午吃麻辣烫", "支出", "餐饮", 1)!;
    expect(first).toEqual({ keyword: "麻辣烫", rules: [rule("麻辣烫", "餐饮")] });
    const second = learn(first.rules, "麻辣烫", "支出", "娱乐", 2)!;
    expect(second.rules).toEqual([rule("麻辣烫", "娱乐", "支出", 2)]);
    expect(forget(second.rules, { keyword: "麻辣烫", type: "支出" })).toEqual([]);
  });
  it("太短的不记，避免误伤", () => {
    expect(learn([], "面", "支出", "餐饮", 1)).toBeNull();
    expect(learn([], "", "支出", "餐饮", 1)).toBeNull();
  });
  it("长的关键词优先，收入和支出分开", () => {
    const rules = [rule("小店", "购物"), rule("测试小店", "餐饮"), rule("测试小店", "其他", "收入")];
    expect(recall(rules, "测试小店 午市", "支出")).toBe("餐饮");
    expect(recall(rules, "测试小店", "收入")).toBe("其他");
    expect(recall(rules, "别的地方", "支出")).toBeNull();
  });
  it("找出同样情况的旧账单", () => {
    const edited = entry({ merchant: "测试小店", category: "餐饮" });
    const same = entry({ merchant: "测试小店", category: "其他" });
    const others = [
      entry({ merchant: "测试小店", category: "购物" }), entry({ merchant: "别家", category: "其他" }),
      entry({ merchant: "测试小店", category: "其他", type: "收入" }),
    ];
    expect(similarEntries([edited, same, ...others], edited, { ...edited, category: "其他" }, "测试小店")).toEqual([same]);
  });
});

describe("记住的词要短", () => {
  it.each([["公司楼下买钵钵鸡", "钵钵鸡"], ["昨天吃了一碗米线", "米线"], ["楼下超市", "楼下超市"], ["给妈妈买衣服", "给妈妈买衣服"]])("%s → %s", (text, want) =>
    expect(toKeyword(text)).toBe(want));
});

describe("一句话记账使用记忆", () => {
  it("规则认不出的分类，记住后直接入库，不再调用模型", async () => {
    const fallback = vi.fn().mockRejectedValue(new Error("模型繁忙"));
    expect((await parseText("中午买蓝胖子 23.5", TODAY, fallback)).confirm).not.toEqual([]);
    expect(fallback).toHaveBeenCalledTimes(1);
    const result = await parseText("晚上买蓝胖子 30", TODAY, fallback, [rule("蓝胖子", "购物")]);
    expect(result).toMatchObject({ parser: "规则", confirm: [], drafts: [{ amountCents: 3000, category: "购物" }] });
    expect(fallback).toHaveBeenCalledTimes(1);
  });
  it("用户的选择优先于内置关键词", async () => {
    const result = await parseText("咖啡 15，地铁 4", TODAY, null, [rule("咖啡", "学习")]);
    expect(result.confirm).toEqual([]);
    expect(result.drafts.map((d) => d.category)).toEqual(["学习", "交通"]);
  });
  it("也会修正模型的分类；复杂句仍然交给模型", async () => {
    const fallback = vi.fn().mockResolvedValue({
      drafts: [{ amountCents: 2300, type: "支出", category: "购物", date: TODAY, note: "麻辣烫" }], parser: "模型",
    });
    const result = await parseText("两个人吃麻辣烫一共 46，平分", TODAY, fallback, [rule("麻辣烫", "餐饮")]);
    expect(fallback).toHaveBeenCalled();
    expect(result.drafts[0].category).toBe("餐饮");
    expect(result.confirm).toContain("金额是推算出来的");
  });
});

describe("导入使用记忆", () => {
  const row = (id: string, merchant: string, type: TxType = "支出"): BillRow =>
    ({ transactionId: id, date: TODAY, amountCents: 100, type, category: "其他", note: `${merchant} 收款`, merchant, status: "正常" });
  it("同商户自动套用，并保存商户名", () => {
    const rows = buildPreview(
      [row("1", "测试小店"), row("2", "别家"), row("3", "测试小店", "收入")], [], [rule("测试小店", "餐饮")]);
    expect(rows.map((r) => [r.category, r.remembered])).toEqual([["餐饮", true], ["其他", false], ["其他", false]]);
    expect(toEntries(rows, 1, () => "x")[0]).toMatchObject({ category: "餐饮", merchant: "测试小店" });
  });
});

describe("保存与备份", () => {
  it("规则存在各自的账本里", async () => {
    const mine = await Ledger.open("mine");
    const demo = await Ledger.open("demo");
    expect(await mine.getRules()).toEqual([]);
    await mine.setRules([rule("麻辣烫", "餐饮")]);
    expect(await mine.getRules()).toEqual([rule("麻辣烫", "餐饮")]);
    expect(await demo.getRules()).toEqual([]);
  });
  it("随备份导出和恢复，旧备份也能读", () => {
    const rules = [rule("麻辣烫", "餐饮")];
    expect(parseBackup(toBackupJson([], rules, 1)).rules).toEqual(rules);
    expect(parseBackup('{"app":"wangwang-ledger","version":1,"entries":[]}').rules).toEqual([]);
    expect(() => parseBackup('{"app":"wangwang-ledger","version":1,"entries":[],"categoryRules":[{"keyword":"x"}]}')).toThrow();
  });
  it("合并时同一关键词以最后修改的为准", () => {
    const merged = mergeRules(
      [rule("甲店", "餐饮", "支出", 5), rule("乙店", "购物")], [rule("甲店", "娱乐", "支出", 3), rule("丙店", "学习")]);
    expect(merged.find((r) => r.keyword === "甲店")?.category).toBe("餐饮");
    expect(merged).toHaveLength(3);
  });
});
