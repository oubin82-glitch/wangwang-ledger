import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { CategoryRule } from "../memory";
import type { Entry } from "../types";

interface LedgerSchema extends DBSchema {
  entries: { key: string; value: Entry; indexes: { date: string; transactionId: string } };
  meta: { key: string; value: unknown };
}

export type Mode = "demo" | "mine";

/** 演示账本和真实账本是两个独立的数据库，不会互相污染 */
export class Ledger {
  private constructor(private db: IDBPDatabase<LedgerSchema>, readonly mode: Mode) {}

  static async open(mode: Mode): Promise<Ledger> {
    const db = await openDB<LedgerSchema>(`wangwang-${mode}`, 1, {
      upgrade(database) {
        const entries = database.createObjectStore("entries", { keyPath: "id" });
        entries.createIndex("date", "date");
        // 没有交易单号的记录不进这个索引；有单号的，数据库层面保证不重复
        entries.createIndex("transactionId", "transactionId", { unique: true });
        database.createObjectStore("meta");
      },
    });
    return new Ledger(db, mode);
  }

  /** 按日期从新到旧，同一天的后记录的在前 */
  async all(): Promise<Entry[]> {
    const entries = await this.db.getAll("entries");
    return entries.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  }

  /** 放在一个事务里：要么全部写入，要么一条都不写 */
  async put(entries: Entry[]): Promise<void> {
    const tx = this.db.transaction("entries", "readwrite");
    const writes = entries.map((entry) => tx.store.put(entry));
    await Promise.all([...writes, tx.done]);
  }

  async remove(ids: string[]): Promise<void> {
    const tx = this.db.transaction("entries", "readwrite");
    await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await this.db.get("meta", key)) as T | undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.db.put("meta", value, key);
  }

  async getRules(): Promise<CategoryRule[]> {
    return (await this.getMeta<CategoryRule[]>("categoryRules")) ?? [];
  }

  async setRules(rules: CategoryRule[]): Promise<void> {
    await this.setMeta("categoryRules", rules);
  }

  close(): void {
    this.db.close();
  }
}
