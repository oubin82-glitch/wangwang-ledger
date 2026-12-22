import { memoryText, similarEntries } from "../memory";
import { CATEGORIES, type Entry } from "../types";
import { remember, type App } from "./app";
import { h, money, select, toast } from "./dom";
import { openForm } from "./form";

async function edit(app: App, entry: Entry): Promise<void> {
  const result = await openForm({
    title: "修改账单", drafts: [entry],
    onDelete: async () => {
      await app.ledger.remove([entry.id]);
      await app.reload();
      toast("已删除", { label: "撤销", run: async () => { await app.ledger.put([entry]); await app.reload(); } });
    },
  });
  if (!result) return;
  const next = result[0];
  const changed = (["amountCents", "type", "category", "date", "note"] as const).some((key) => next[key] !== entry[key]);
  if (!changed && next.counted === entry.counted) return;
  const saved = { ...entry, ...next, edited: entry.edited || changed, updatedAt: Date.now() } as Entry;
  await app.ledger.put([saved]);
  const keyword = saved.category === entry.category ? null
    : await remember(app, memoryText(saved), saved.type, saved.category);
  await app.reload();
  if (!keyword) { toast("已保存"); return; }

  const message = `已保存。以后“${keyword}”记为${saved.category}`;
  const others = similarEntries(app.entries, saved, entry.category, keyword);
  if (!others.length) { toast(message); return; }
  toast(message, {
    label: `另外 ${others.length} 笔也改`,
    run: async () => {
      await app.ledger.put(others.map((e) => ({ ...e, category: saved.category, edited: true, updatedAt: Date.now() })));
      await app.reload();
      toast(`又改了 ${others.length} 笔`, { label: "撤销", run: async () => { await app.ledger.put(others); await app.reload(); } });
    },
  }, 8000);
}

/** 按日期分组的账单列表，首页和账单页共用 */
export function entryList(app: App, entries: Entry[]): HTMLElement {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) groups.set(entry.date, [...(groups.get(entry.date) ?? []), entry]);
  return h("div", { class: "entries" }, [...groups].map(([date, items]) => h("div", {}, h("h3", {}, date),
    h("ul", {}, items.map((e) => h("li", {}, h("button", { type: "button", onclick: () => edit(app, e) },
      h("span", { class: "tag" }, e.category),
      h("span", { class: "note" }, e.note || e.category, !e.counted && h("small", {}, "不计入收支")),
      h("span", { class: e.type === "收入" ? "amount income" : "amount" },
        `${e.type === "收入" ? "+" : "−"}${money(e.amountCents)}`))))))));
}

const filters = { from: "", to: "", category: "", keyword: "" };
const PAGE = 100;

export function filterEntries(entries: Entry[], f: typeof filters): Entry[] {
  const keyword = f.keyword.trim().toLowerCase();
  return entries.filter((e) =>
    (!f.from || e.date >= f.from) && (!f.to || e.date <= f.to) && (!f.category || e.category === f.category) &&
    (!keyword || `${e.note} ${e.rawText ?? ""}`.toLowerCase().includes(keyword)));
}

export async function renderList(app: App): Promise<HTMLElement> {
  const results = h("div", {});
  let limit = PAGE;

  const update = () => {
    const found = filterEntries(app.entries, filters);
    results.replaceChildren(
      h("p", { class: "hint" }, `共 ${found.length} 笔`),
      found.length ? entryList(app, found.slice(0, limit))
        : h("p", { class: "empty" }, app.entries.length ? "没有符合条件的账单，换个条件试试。" : "还没有账单，去首页记一笔吧。"),
      ...(found.length > limit ? [h("button", { type: "button", onclick: () => { limit += PAGE; update(); } }, "显示更多")] : []));
  };
  const bind = (key: keyof typeof filters) => (event: Event) => {
    filters[key] = (event.target as HTMLInputElement).value;
    limit = PAGE;
    update();
  };

  const from = h("input", { type: "date", value: filters.from, "aria-label": "开始日期", onchange: bind("from") });
  const to = h("input", { type: "date", value: filters.to, "aria-label": "结束日期", onchange: bind("to") });
  const category = select(["", ...CATEGORIES], filters.category, { "aria-label": "分类", onchange: bind("category") });
  category.options[0].textContent = "全部分类";
  const keyword = h("input", { type: "search", placeholder: "搜索备注", value: filters.keyword, "aria-label": "关键词", oninput: bind("keyword") });
  update();

  return h("section", {}, h("h1", {}, "账单"),
    h("div", { class: "filters" }, from, h("span", {}, "至"), to, category, keyword,
      h("button", { type: "button", onclick: () => {
        Object.assign(filters, { from: "", to: "", category: "", keyword: "" });
        from.value = to.value = category.value = keyword.value = "";
        update();
      } }, "清空")),
    results);
}
