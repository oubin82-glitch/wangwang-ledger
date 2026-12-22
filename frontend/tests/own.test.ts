import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Ledger } from "../src/db/store";
import { demoEntries } from "../src/demo/data";
import { carryOver, isOwn } from "../src/demo/own";
import { entry } from "./helpers";

const noodles = () => entry({ note: "吃面", rawText: "吃面18", amountCents: 1800 });
const rule = { keyword: "钵钵鸡", type: "支出" as const, category: "餐饮" as const, updatedAt: 1 };

afterEach(async () => {
  for (const mode of ["demo", "mine"] as const) {
    const ledger = await Ledger.open(mode);
    await ledger.remove((await ledger.all()).map((e) => e.id));
    await ledger.setRules([]);
    ledger.close();
  }
});

describe("把演示账本里自己记的账搬走", () => {
  it("分得清示例和自己记的", () => {
    expect(demoEntries("2026-12-22", 1).some(isOwn)).toBe(false);
    expect(isOwn(entry({ id: "fixed-demo-vip-2026-12" }))).toBe(false);
    expect(isOwn(entry({ rawText: "早餐 8 块，打车 25" }))).toBe(false);
    expect(isOwn(noodles())).toBe(true);
    expect(isOwn(entry({ rawText: undefined }))).toBe(true);
  });

  it("只搬自己的，示例留下；分类记忆一起带；可以撤销", async () => {
    const demo = await Ledger.open("demo");
    const mine = await Ledger.open("mine");
    const samples = demoEntries("2026-12-22", 1);
    const own = noodles();
    await demo.put([...samples, own]);
    await demo.setRules([rule]);
    const result = await carryOver(demo, mine);
    demo.close();
    expect(result).toMatchObject({ moved: 1, same: 0 });
    expect(await mine.all()).toEqual([own]);
    expect(await mine.getRules()).toEqual([rule]);

    await result.undo();
    expect(await mine.all()).toEqual([]);
    expect(await mine.getRules()).toEqual([]);
    const again = await Ledger.open("demo");
    expect(await again.all()).toHaveLength(samples.length + 1);
  });

  it("已经手动重记过的不会变成两笔，也不会从演示账本删掉", async () => {
    const demo = await Ledger.open("demo");
    const mine = await Ledger.open("mine");
    await demo.put([noodles()]);
    await mine.put([noodles()]);
    expect(await carryOver(demo, mine)).toMatchObject({ moved: 0, same: 1 });
    expect(await mine.all()).toHaveLength(1);
    expect(await demo.all()).toHaveLength(1);
  });

  it("写入失败时，演示账本里的账还在", async () => {
    const demo = await Ledger.open("demo");
    const mine = await Ledger.open("mine");
    await demo.put([noodles()]);
    vi.spyOn(mine, "put").mockRejectedValueOnce(new Error("空间不足"));
    await expect(carryOver(demo, mine)).rejects.toThrow("空间不足");
    expect(await demo.all()).toHaveLength(1);
  });
});
