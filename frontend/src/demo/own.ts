/** 有人会直接在演示账本里记真账：认出这些账，切换时搬到“我的账本” */
import { Ledger } from "../db/store";
import { mergeRules } from "../memory";
import type { Entry } from "../types";
import { DEMO_EXAMPLES } from "./data";

/** 示例数据、示例的固定支出、照着例句点出来的，都不算自己的账 */
export const isOwn = (entry: Entry): boolean =>
  !/^(?:fixed-)?demo-/.test(entry.id) && !DEMO_EXAMPLES.includes(entry.rawText?.trim() ?? "");

const sameBill = (a: Entry, b: Entry) =>
  a.date === b.date && a.amountCents === b.amountCents && a.type === b.type && a.note === b.note;

export interface CarryResult {
  moved: number;
  /** 我的账本里已经有一样的，留在演示账本没有动 */
  same: number;
  undo(): Promise<void>;
}

/** 先写入我的账本，成功后才从演示账本删除，中途出错也不会丢 */
export async function carryOver(demo: Ledger, mine: Ledger): Promise<CarryResult> {
  const own = (await demo.all()).filter(isOwn);
  const existing = await mine.all();
  const moving = own.filter((entry) => !existing.some((e) => sameBill(e, entry)));
  const ids = moving.map((e) => e.id);
  const rulesBefore = await mine.getRules();
  if (moving.length) {
    await mine.put(moving);
    await mine.setRules(mergeRules(rulesBefore, await demo.getRules()));
    await demo.remove(ids);
  }
  return {
    moved: moving.length,
    same: own.length - moving.length,
    undo: async () => {
      // 搬完后演示账本的连接已经关了，重新打开再放回去
      const back = await Ledger.open("demo");
      await back.put(moving);
      back.close();
      await mine.remove(ids);
      await mine.setRules(rulesBefore);
    },
  };
}
