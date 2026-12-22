import type { Entry } from "../src/types";

let counter = 0;
export function entry(overrides: Partial<Entry> = {}): Entry {
  counter += 1;
  return {
    id: `t${counter}`, amountCents: 1000, type: "支出", category: "餐饮", date: "2026-12-10", note: "测试",
    source: "手动", parser: "无", counted: true, edited: false, createdAt: counter, updatedAt: counter, ...overrides,
  };
}
