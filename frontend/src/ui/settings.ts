import { checkAccess, getAccessCode, setAccessCode } from "../api";
import { mergeBackup, parseBackup, toCsv } from "../db/backup";
import { forget, mergeRules } from "../memory";
import { longestStreak } from "../stats/habit";
import { usageStats } from "../stats/usage";
import { today, type App } from "./app";
import { backUp } from "./backup";
import { mergeFixed } from "../plan";
import { download, h, toast } from "./dom";
import { budgetSettings, fixedSettings } from "./plan";
import { versionCard } from "./update";

export async function renderSettings(app: App): Promise<HTMLElement> {
  const demo = app.ledger.mode === "demo";
  const lastBackup = await app.ledger.getMeta<number>("lastBackupAt");

  const mode = h("div", { class: "card" }, h("h2", {}, "账本"),
    h("p", {}, demo ? "现在是演示模式，里面的账单都是虚构的，与你的真实账单分开存放。切换时会带上你自己记的账，示例不带。" : "现在是我的账本，账单只存在这台设备的浏览器里。"),
    h("button", { type: "button", class: demo ? "primary" : "", onclick: () => app.switchMode(demo ? "mine" : "demo") },
      demo ? "切换到我的账本" : "切换到演示模式"));
  const csv = h("button", { type: "button", onclick: () =>
    download(`wangwang-${demo ? "demo-" : ""}${today()}.csv`, toCsv(app.entries), "text/csv;charset=utf-8") }, "导出 CSV");

  const memory = h("div", { class: "card" }, h("h2", {}, "分类记忆"),
    h("p", { class: "hint" }, app.rules.length
      ? `这些说法和商户会自动用你选过的分类，共 ${app.rules.length} 条。删除后恢复默认判断，不影响已有账单。`
      : "还没有记住任何分类。改一次某笔账的分类，以后相同的说法或商户就会自动用新分类。"),
    app.rules.length ? h("ul", { class: "rules" }, app.rules.map((rule) => h("li", {},
      h("span", { class: "note" }, rule.keyword, rule.type === "收入" && h("small", {}, "收入")),
      h("span", { class: "tag" }, rule.counted ? `${rule.category}，计入收支` : rule.category),
      h("button", { type: "button", class: "link", "aria-label": `删除“${rule.keyword}”的分类记忆`, onclick: async () => {
        const before = app.rules;
        await app.ledger.setRules(forget(before, rule));
        await app.reload();
        toast(`已删除“${rule.keyword}”`, { label: "撤销", run: async () => { await app.ledger.setRules(before); await app.reload(); } });
      } }, "删除")))) : null);

  if (demo) return h("section", {}, h("h1", {}, "设置"), mode, budgetSettings(app), fixedSettings(app), memory, h("div", { class: "card" }, h("h2", {}, "导出"), csv), versionCard());

  const code = h("input", { type: "password", autocomplete: "off", placeholder: "backend/.env 里的 ACCESS_CODE", value: getAccessCode() });
  const codeState = h("p", { class: "hint", role: "status" }, getAccessCode() ? "已保存口令" : "未填写，只使用本地规则");
  const saveCode = async () => {
    const value = code.value.trim();
    if (!value) { setAccessCode(""); codeState.textContent = "已清除，只使用本地规则"; return; }
    codeState.textContent = "正在检查…";
    try {
      const { configured } = await checkAccess(value);
      setAccessCode(value);
      codeState.textContent = configured ? "口令正确，大模型可以使用" : "口令正确，但后端还没有填写 API Key";
    } catch (error) {
      codeState.textContent = `没有保存：${error instanceof Error ? error.message : "检查失败"}`;
    }
  };

  const restore = h("input", { type: "file", accept: ".json,application/json", id: "backup-file", onchange: async () => {
    const file = restore.files?.[0];
    if (!file) return;
    try {
      const backup = parseBackup(await file.text());
      const { toWrite, skipped } = mergeBackup(app.entries, backup.entries);
      await app.ledger.put(toWrite);
      await app.ledger.setRules(mergeRules(app.rules, backup.rules));
      await app.ledger.setMeta("fixedBills", mergeFixed(app.fixed, backup.fixed));
      await app.ledger.setMeta("noSpend", [...new Set([...app.noSpend, ...backup.noSpend])]);
      if (!app.budget) await app.ledger.setMeta("budget", backup.budget); // 现在已经设了预算就不覆盖
      await app.reload();
      toast(`已恢复 ${toWrite.length} 笔，跳过已有的 ${skipped} 笔`);
    } catch (error) {
      toast(error instanceof Error ? error.message : "恢复失败", undefined, 6000);
      restore.value = "";
    }
  } });

  const usage = usageStats(app.entries);
  const facts: [string, string][] = [
    ["累计使用", `${usage.activeDays} 天`],
    ["最长连续", `${longestStreak(app.entries, app.noSpend, today())} 天`],
    ["总笔数", `${usage.total} 笔`],
    ["平均录入", usage.averageInputMs === null ? "暂无" : `${(usage.averageInputMs / 1000).toFixed(1)} 秒`],
    ["解析后被修改", usage.editedRate === null ? "暂无" : `${(usage.editedRate * 100).toFixed(1)}%`],
  ];

  return h("section", {}, h("h1", {}, "设置"), mode, budgetSettings(app), fixedSettings(app),
    h("div", { class: "card" }, h("h2", {}, "备份"),
      h("p", {}, "账单没有上传到任何服务器。清除浏览器数据、换手机或换电脑都会丢失，请定期备份。"),
      h("p", { class: "hint" }, lastBackup ? `上次备份：${new Date(lastBackup).toLocaleDateString("zh-CN")}` : "还没有备份过"),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "primary", onclick: () => backUp(app) }, "导出备份"),
        h("label", { class: "file small", for: "backup-file" }, "恢复备份", restore), csv)),
    memory,
    h("div", { class: "card" }, h("h2", {}, "大模型解析"),
      h("p", {}, "填写访问口令后，规则看不懂的句子会发送给智谱大模型解析。请不要输入银行卡号、身份证号等信息。"),
      h("div", { class: "actions" }, code, h("button", { type: "button", onclick: saveCode }, "保存")), codeState),
    h("div", { class: "card" }, h("h2", {}, "使用统计"),
      h("div", { class: "tiles" }, facts.map(([name, value]) => h("div", {}, h("span", {}, name), h("strong", {}, value)))),
      h("p", { class: "hint" }, "只在本机计算，不上传。连续是指每天都有账或标了没花钱，后来补上的也算。平均录入从开始输入算到保存，不含导入的账单和超过 10 分钟的记录。")),
    versionCard());
}
