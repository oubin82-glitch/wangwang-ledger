import { recall, type CategoryRule } from "../memory";
import { daysBetween } from "../parser/date";
import type { Entry } from "../types";
import { parseAlipay } from "./alipay";
import type { Bill, BillRow, Cell } from "./table";
import { parseWechat } from "./wechat";

export type { Bill, BillRow } from "./table";

/** 在浏览器里读取文件，不上传。解析库用到时才加载，首页打开更快。 */
export async function readBill(file: File): Promise<Bill> {
  if (file.size > 20 * 1024 * 1024) throw new Error("文件超过 20 MB，请分段导出");
  if (/\.csv$/i.test(file.name)) {
    return parseRows(await parseCsv(decodeCsv(await file.arrayBuffer())));
  }
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import("read-excel-file/browser");
    const rows = await readSheet(file).catch(() => { throw new Error("这个 .xlsx 文件打不开，可能没下载完整，请重新导出再试"); });
    return parseRows(rows);
  }
  if (/\.(?:zip|rar|7z)$/i.test(file.name)) throw new Error("这是压缩包。请先用收到的密码解压，再选里面的账单文件");
  throw new Error("只支持支付宝的 .csv 和微信的 .xlsx 账单");
}

/** 支付宝文件的头部用 \r\n、明细用 \n，先统一换行，否则所有明细会粘成一行 */
export async function parseCsv(content: string): Promise<string[][]> {
  const { default: Papa } = await import("papaparse");
  return Papa.parse<string[]>(content.replace(/\r\n?/g, "\n"), { delimiter: ",", skipEmptyLines: true }).data;
}

/** 支付宝导出的是 GB18030；万一被另存成 UTF-8 也能读 */
export function decodeCsv(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("gb18030").decode(buffer);
  }
}

export function parseRows(rows: Cell[][]): Bill {
  const header = rows.find((row) => String(row[0] ?? "").trim() === "交易时间")?.map((c) => String(c ?? "").trim());
  return header?.includes("交易单号") ? parseWechat(rows) : parseAlipay(rows);
}

export type PreviewKind = "新增" | "重复" | "疑似重复" | "异常" | "跳过";

export interface PreviewRow extends BillRow {
  kind: PreviewKind;
  selected: boolean;
  /** 分类来自用户以前的修改 */
  remembered: boolean;
}

/** 和已有账单比对。只标记，不删除任何东西。 */
export function buildPreview(bill: BillRow[], existing: Entry[], memory: CategoryRule[] = []): PreviewRow[] {
  const rows = bill.map((row) => {
    const category = recall(memory, `${row.merchant} ${row.note}`, row.type);
    return { ...row, category: category ?? row.category, remembered: category !== null };
  });
  const known = new Set(existing.map((e) => e.transactionId).filter(Boolean));
  const manual = existing.filter((e) => e.source !== "导入");
  const usedManual = new Set<string>();

  return rows.map((row): PreviewRow => {
    if (row.status === "跳过") return { ...row, kind: "跳过", selected: false };
    if (known.has(row.transactionId)) return { ...row, kind: "重复", selected: false, reason: "交易单号已导入过" };
    known.add(row.transactionId);
    if (row.status === "待定") return { ...row, kind: "异常", selected: false };

    // 手动记过的同一笔：金额相同、日期相差不超过 1 天；一条手动记录只对应一行
    const twin = manual
      .filter((e) => !usedManual.has(e.id) && e.type === row.type && e.amountCents === row.amountCents)
      .map((entry) => ({ entry, gap: Math.abs(daysBetween(entry.date, row.date)) }))
      .filter(({ gap }) => gap <= 1)
      .sort((a, b) => a.gap - b.gap)[0];
    if (twin) {
      usedManual.add(twin.entry.id);
      return {
        ...row, kind: "疑似重复", selected: false,
        reason: `可能就是你记过的“${twin.entry.note || twin.entry.category}”（${twin.entry.date}）`,
      };
    }
    return { ...row, kind: "新增", selected: true };
  });
}

export function toEntries(rows: PreviewRow[], now: number, newId: () => string): Entry[] {
  return rows.filter((row) => row.selected && row.kind !== "跳过" && row.kind !== "重复").map((row) => ({
    id: newId(), amountCents: row.amountCents, type: row.type, category: row.category, date: row.date,
    note: row.note, merchant: row.merchant, source: "导入", parser: "无", transactionId: row.transactionId,
    counted: true, edited: false, createdAt: now, updatedAt: now,
  }));
}
