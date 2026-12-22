import type { Ledger, Mode } from "../db/store";
import { toLocalDate } from "../parser/date";
import type { Entry } from "../types";

/** 各页面共用的上下文 */
export interface App {
  ledger: Ledger;
  entries: Entry[];
  /** 从数据库重新读取并刷新当前页面 */
  reload(): Promise<void>;
  switchMode(mode: Mode): Promise<void>;
}

export const today = () => toLocalDate(new Date());
