import { toBackupJson } from "../db/backup";
import { today, type App } from "./app";
import { download, toast } from "./dom";

/** 手机上打开系统的分享菜单，能直接存到“文件”或发给自己；不支持时改为下载 */
async function shareFile(file: File): Promise<"shared" | "cancelled" | "unsupported"> {
  if (!matchMedia("(pointer: coarse)").matches || !navigator.canShare?.({ files: [file] })) return "unsupported";
  try {
    await navigator.share({ files: [file] });
    return "shared";
  } catch (error) {
    // 有的浏览器不让分享这种文件，也会报错，这时改为下载
    return error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "unsupported";
  }
}

export async function backUp(app: App): Promise<void> {
  const now = Date.now();
  const name = `wangwang-backup-${today()}.json`;
  const json = toBackupJson(app.entries, app.rules, now, { budget: app.budget, fixed: app.fixed, noSpend: app.noSpend });
  const count = app.entries.length;
  const result = await shareFile(new File([json], name, { type: "application/json" }));
  if (result === "cancelled") { toast("没有备份，账单还只在这台设备里"); return; }
  if (result === "unsupported") download(name, json, "application/json");
  await app.ledger.setMeta("lastBackupAt", now);
  await app.reload();
  toast(result === "shared" ? `已备份 ${count} 笔，请确认文件已经存好`
    : `已导出 ${count} 笔。请到“下载”里确认有 ${name}`, undefined, 6000);
}
