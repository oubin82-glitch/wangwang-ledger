import { buildPreview, readBill, toEntries, type Bill, type PreviewKind, type PreviewRow } from "../importer";
import { CATEGORIES, type Category } from "../types";
import { remember, type App } from "./app";
import { h, money, select, toast } from "./dom";

const HELP: Record<PreviewKind, string> = {
  新增: "默认导入，不想要的可以取消勾选",
  疑似重复: "和你自己记过的账很像，确实是另一笔再勾选",
  异常: "转账、红包、提现、找不到原单的退款等，需要计入收支的再勾选",
  重复: "交易单号已经导入过",
  跳过: "交易关闭、已退款，不会导入",
};
const ORDER: PreviewKind[] = ["新增", "疑似重复", "异常", "重复", "跳过"];

function totalsCheck({ declared, computed }: Bill): HTMLElement {
  if (!declared) return h("p", { class: "notice" }, "文件头部没有合计数，无法核对是否读全。");
  const items = [["收入", declared.income, computed.income], ["支出", declared.expense, computed.expense],
    ["不计收支", declared.neutral, computed.neutral]] as const;
  const same = items.every(([, a, b]) => a === b);
  return h("div", { class: "check-box" },
    h("p", {}, same ? "✓ 逐行合计与文件头部一致，没有漏读" : "⚠ 逐行合计与文件头部不一致，请核对后再导入"),
    h("ul", {}, items.map(([name, a, b]) => h("li", {}, `${name}：文件 ${money(a)}，程序 ${money(b)}`))));
}

export async function renderImport(app: App): Promise<HTMLElement> {
  const body = h("div", {});

  function showPreview(bill: Bill, rows: PreviewRow[]): void {
    const pickers = new Map<PreviewRow, HTMLSelectElement>();
    const changed = new Set<PreviewRow>();
    /** 改一笔，同一商户、同方向的一起改 */
    const setCategory = (row: PreviewRow, category: Category) => {
      changed.add(row);
      for (const [other, picker] of pickers) {
        if (other.merchant !== row.merchant || other.type !== row.type) continue;
        other.category = category;
        picker.value = category;
      }
    };
    const categoryPicker = (row: PreviewRow) => {
      const picker = select(CATEGORIES, row.category, {
        "aria-label": `${row.note}的分类`, onchange: () => setCategory(row, picker.value as Category),
      });
      pickers.set(row, picker);
      return picker;
    };
    const button = h("button", { type: "button", class: "primary big", onclick: async () => {
      button.disabled = true;
      try {
        const entries = toEntries(rows, Date.now(), () => crypto.randomUUID());
        const rulesBefore = app.rules;
        await app.ledger.put(entries);
        for (const row of changed) await remember(app, row.merchant, row.type, row.category);
        body.replaceChildren();
        await app.reload();
        toast(`已导入 ${entries.length} 笔`, { label: "撤销", run: async () => {
          await app.ledger.remove(entries.map((e) => e.id));
          if (changed.size) await app.ledger.setRules(rulesBefore);
          await app.reload();
        } });
      } catch {
        button.disabled = false;
        toast("导入失败，没有写入任何账单");
      }
    } });
    const count = () => {
      const n = rows.filter((r) => r.selected).length;
      button.textContent = n ? `导入选中的 ${n} 笔` : "没有选中账单";
      button.disabled = !n;
    };
    count();

    const unsorted = rows.filter((r) => r.kind === "新增" && r.category === "其他").length;
    body.replaceChildren(
      h("h2", {}, `${bill.platform}账单`), totalsCheck(bill),
      unsorted ? h("p", { class: "notice" },
        `有 ${unsorted} 笔新增账单分在“其他”。可以直接改分类：同一商户的会一起改，导入后会记住，下次自动用。`) : "",
      h("div", { class: "tiles" }, ORDER.map((kind) =>
        h("div", {}, h("span", {}, kind), h("strong", {}, String(rows.filter((r) => r.kind === kind).length))))),
      ...ORDER.map((kind) => {
        const group = rows.filter((r) => r.kind === kind);
        const fixed = kind === "重复" || kind === "跳过";
        if (!group.length) return "";
        return h("details", { open: !fixed }, h("summary", {}, `${kind}（${group.length}）`), h("p", { class: "hint" }, HELP[kind]),
          h("ul", { class: "preview" }, group.map((r) => h("li", {}, h("label", {},
            !fixed && h("input", { type: "checkbox", checked: r.selected, onchange: (event: Event) => {
              r.selected = (event.target as HTMLInputElement).checked;
              count();
            } }),
            fixed && h("span", { class: "tag" }, r.category),
            h("span", { class: "note" }, r.note, h("small", {}, [r.date, r.remembered && "按你的分类记忆", r.reason].filter(Boolean).join(" · "))),
            h("span", { class: r.type === "收入" ? "amount income" : "amount" }, `${r.type === "收入" ? "+" : "−"}${money(r.amountCents)}`)), !fixed && categoryPicker(r)))));
      }),
      h("div", { class: "sticky" }, button));
  }

  const picker = h("input", { type: "file", accept: ".csv,.xlsx", id: "bill-file", onchange: async () => {
    const file = picker.files?.[0];
    if (!file) return;
    body.replaceChildren(h("p", { class: "empty" }, "正在读取…"));
    try {
      const bill = await readBill(file);
      showPreview(bill, buildPreview(bill.rows, app.entries, app.rules));
    } catch (error) {
      body.replaceChildren(h("p", { class: "notice" }, error instanceof Error ? error.message : "文件读取失败"));
    }
    picker.value = "";
  } });

  if (app.ledger.mode === "demo") {
    return h("section", {}, h("h1", {}, "导入账单"),
      h("p", { class: "notice" }, "演示模式不读取真实账单。切换到“我的账本”后，就能导入微信和支付宝账单。"),
      h("button", { type: "button", class: "primary", onclick: () => app.switchMode("mine") }, "切换到我的账本"));
  }
  return h("section", {}, h("h1", {}, "导入账单"),
    h("p", {}, "漏记了也没关系，把账单文件选进来就能补齐。文件只在你的浏览器里读取，不会上传。"),
    h("label", { class: "file", for: "bill-file" }, "选择微信 .xlsx 或支付宝 .csv 账单", picker),
    body);
}
