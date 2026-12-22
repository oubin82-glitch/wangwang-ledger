import type { Category, TxType } from "../types";

export type Cell = string | number | boolean | Date | null | undefined;
export type Platform = "支付宝" | "微信";

export interface BillTotals { income: number; expense: number; neutral: number }

/** 从账单文件读出的一行，已经判断好该怎么处理 */
export interface BillRow {
  transactionId: string;
  date: string;
  amountCents: number;
  type: TxType;
  category: Category;
  note: string;
  /** 分类记忆用的名字：优先商户，没有就用说明或交易分类 */
  merchant: string;
  /** 正常：默认导入；待定：由用户决定；跳过：不应导入（如交易关闭） */
  status: "正常" | "待定" | "跳过";
  reason?: string;
}

export interface Bill {
  platform: Platform;
  rows: BillRow[];
  /** 文件头部自己写的合计 */
  declared: BillTotals | null;
  /** 程序按同样口径逐行算出的合计，用来核对有没有漏读 */
  computed: BillTotals;
}

export type RawRecord = Record<string, Cell>;

/** 按“交易时间”所在行定位表头，不依赖固定行号 */
export function readTable(rows: Cell[][], required: string[]): { preamble: string[]; records: RawRecord[] } {
  const headerIndex = rows.findIndex((row) => text(row[0]) === "交易时间");
  if (headerIndex < 0) throw new Error("没找到“交易时间”表头，请确认是微信或支付宝导出的原始账单");
  const header = rows[headerIndex].map(text);
  const missing = required.filter((name) => !header.includes(name));
  if (missing.length) throw new Error(`账单缺少这些列：${missing.join("、")}，格式可能已经变化`);

  const records = rows
    .slice(headerIndex + 1)
    .filter((row) => text(row[0]))
    .map((row) => Object.fromEntries(header.map((name, i) => [name, row[i]])));
  if (!records.length) throw new Error("文件里没有读到任何交易明细");
  return { preamble: rows.slice(0, headerIndex).map((row) => text(row[0])), records };
}

/** 单号末尾带制表符，空值写成“/”，统一清理 */
export function text(cell: Cell): string {
  const value = cell === null || cell === undefined ? "" : String(cell).trim();
  return value === "/" ? "" : value;
}

export function toCents(cell: Cell): number {
  const value = typeof cell === "number" ? cell : Number(text(cell).replace(/[¥￥,]/g, ""));
  if (!Number.isFinite(value) || text(cell) === "") throw new Error("有一行的金额无法识别，已停止导入");
  return Math.round(value * 100);
}

/** Excel 日期由库转成 UTC 时间，直接取 UTC 年月日就是账单上的北京时间 */
export function toDate(cell: Cell): string {
  const value = cell instanceof Date ? cell.toISOString().slice(0, 10) : text(cell).slice(0, 10).replaceAll("/", "-");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("有一行的交易时间无法识别，已停止导入");
  return value;
}

export function readDeclared(preamble: string[]): BillTotals | null {
  const find = (label: string) => {
    for (const line of preamble) {
      const match = line.match(new RegExp(`^(?:${label})[：:]\\s*\\d+笔\\s*([\\d.,]+)元`));
      if (match) return toCents(match[1]);
    }
    return null;
  };
  const [income, expense, neutral] = [find("收入"), find("支出"), find("不计收支|中性交易")];
  return income === null || expense === null ? null : { income, expense, neutral: neutral ?? 0 };
}
