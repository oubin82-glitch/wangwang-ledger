import { memoryText, similarEntries } from "../memory";
import { dayTitle } from "../parser/date";
import { isMove } from "../parser/transfer";
import { PRESETS, presetRange, totals, type Preset } from "../stats/summary";
import { CATEGORIES, type Entry } from "../types";
import { changeText, remember, today, type App } from "./app";
import { h, money, select, toast } from "./dom";
import { openForm } from "./form";
import { categoryIcon } from "./icons";

async function remove(app: App, entry: Entry): Promise<void> {
  await app.ledger.remove([entry.id]);
  await app.reload();
  toast("已删除", { label: "撤销", run: async () => { await app.ledger.put([entry]); await app.reload(); } });
}

export async function editEntry(app: App, entry: Entry): Promise<void> {
  const result = await openForm({
    title: "修改账单", drafts: [entry],
    onDelete: () => remove(app, entry),
  });
  if (!result) return;
  const next = result[0];
  const changed = (["amountCents", "type", "category", "date", "note"] as const).some((key) => next[key] !== entry[key]);
  if (!changed && next.counted === entry.counted) return;
  const saved = { ...entry, ...next, edited: entry.edited || changed, updatedAt: Date.now() } as Entry;
  await app.ledger.put([saved]);
  // “午饭”偶尔不计入，不代表以后都不计入；只有存钱、还信用卡这类才记住
  const change = {
    ...(saved.category !== entry.category && { category: saved.category }),
    ...(saved.counted !== entry.counted && isMove(saved.note) && { counted: saved.counted }),
  };
  const keyword = Object.keys(change).length
    ? await remember(app, memoryText(saved), saved.type, saved.category, change.counted) : null;
  await app.reload();
  if (!keyword) { toast("已保存"); return; }

  const message = `已保存。以后“${keyword}”${changeText(change)}`;
  const others = similarEntries(app.entries, saved, entry, keyword).filter((e) => change.counted === undefined || isMove(e.note));
  if (!others.length) { toast(message); return; }
  toast(message, {
    label: `另外 ${others.length} 笔也改`,
    run: async () => {
      await app.ledger.put(others.map((e) => ({ ...e, ...change, edited: true, updatedAt: Date.now() })));
      await app.reload();
      toast(`又改了 ${others.length} 笔`, { label: "撤销", run: async () => { await app.ledger.put(others); await app.reload(); } });
    },
  }, 8000);
}

/** 长按或右键弹出的菜单。删除后可以撤销，所以不再二次确认。 */
function openMenu(app: App, entry: Entry): void {
  if (document.querySelector("dialog[open]")) return;
  const close = () => { dialog.close(); dialog.remove(); };
  const action = (label: string, run: () => void, props = {}) =>
    h("button", { type: "button", ...props, onclick: () => { close(); run(); } }, label);
  const dialog = h("dialog", {
    class: "menu", "aria-label": "账单操作", onclose: () => dialog.remove(),
    onclick: (event: Event) => { if (event.target === dialog) close(); }, // 点空白处关闭
  },
  h("p", {}, `${entry.note || entry.category}　${money(entry.amountCents)} 元`),
  h("div", { class: "menu-actions" },
    action("修改", () => void editEntry(app, entry)),
    action("删除", () => void remove(app, entry), { class: "danger" })));
  document.body.append(dialog);
  dialog.showModal();
}

const LONG_PRESS_MS = 500;

/** 短按修改，长按或右键出菜单。手指移动说明在滚动页面，不算长按。 */
function pressHandlers(onTap: () => void, onLongPress: () => void) {
  let timer = 0;
  let start = { x: 0, y: 0 };
  let longPressed = false;
  const cancel = () => clearTimeout(timer);
  return {
    onpointerdown: (event: PointerEvent) => {
      longPressed = false;
      cancel();
      if (event.button !== 0) return;
      start = { x: event.clientX, y: event.clientY };
      timer = window.setTimeout(() => { longPressed = true; onLongPress(); }, LONG_PRESS_MS);
    },
    onpointermove: (event: PointerEvent) => {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) cancel();
    },
    onpointerup: cancel, onpointercancel: cancel, onpointerleave: cancel,
    // 安卓长按也会触发这个事件，顺便挡住系统自带的菜单
    oncontextmenu: (event: Event) => { event.preventDefault(); cancel(); longPressed = true; onLongPress(); },
    onclick: (event: MouseEvent) => {
      const keyboard = event.detail === 0; // 键盘回车触发的点击，不受长按影响
      if (!longPressed || keyboard) onTap();
      longPressed = false;
    },
  };
}

function groupByDate(entries: Entry[]): Map<string, Entry[]> {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const group = groups.get(entry.date);
    if (group) group.push(entry); else groups.set(entry.date, [entry]);
  }
  return groups;
}

const sumText = (entries: Entry[]) => {
  const { expense, income } = totals(entries);
  return [expense && `支出 ${money(expense)}`, income && `收入 ${money(income)}`].filter(Boolean).join(" · ");
};

/** 按日期分组的账单列表。只显示一部分时，每天的合计仍按 all 算，不会偏小 */
export function entryList(app: App, entries: Entry[], all = entries): HTMLElement {
  const days = groupByDate(all);
  return h("div", { class: "entries" }, [...groupByDate(entries)].map(([date, items]) => h("div", {},
    h("h3", {}, h("span", {}, dayTitle(date, today())), h("span", {}, sumText(days.get(date) ?? items))),
    h("ul", {}, items.map((e) => h("li", {}, h("button", { type: "button", ...pressHandlers(() => void editEntry(app, e), () => openMenu(app, e)) },
      categoryIcon(e.category),
      h("span", { class: "note" }, e.note || e.category, h("small", {}, e.category, !e.counted && " · 不计入收支")),
      // 不计入收支的，钱没变多也没变少，不写正负号
      h("span", { class: !e.counted ? "amount aside" : e.type === "收入" ? "amount income" : "amount" },
        `${!e.counted ? "" : e.type === "收入" ? "+" : "−"}${money(e.amountCents)}`))))))));
}

const NO_FILTER = {
  range: "全部" as Preset | "自定义", from: "", to: "", type: "", category: "", keyword: "",
};
const filters = { ...NO_FILTER };
const PAGE = 100;
let limit = PAGE;

export function clearFilters(): void {
  Object.assign(filters, NO_FILTER);
  limit = PAGE;
}

/** 从看板跳过来，直接看这一类的账单 */
export function showInList(change: Partial<typeof NO_FILTER>): void {
  clearFilters();
  Object.assign(filters, change);
  location.hash = "list";
}

type Conditions = Pick<typeof NO_FILTER, "from" | "to" | "category" | "keyword"> & { type?: string };

/** 关键词会找备注、原话、商户、分类和金额 */
export function filterEntries(entries: Entry[], f: Conditions): Entry[] {
  const keyword = f.keyword.trim().toLowerCase();
  return entries.filter((e) =>
    (!f.from || e.date >= f.from) && (!f.to || e.date <= f.to) && (!f.type || e.type === f.type) && (!f.category || e.category === f.category) &&
    (!keyword || `${e.note} ${e.rawText ?? ""} ${e.merchant ?? ""} ${e.category} ${(e.amountCents / 100).toFixed(2)}`.toLowerCase().includes(keyword)));
}

export async function renderList(app: App): Promise<HTMLElement> {
  const results = h("div", {});
  const preset = () => presetRange(filters.range as Preset, today(), app.entries);

  const update = () => {
    const custom = filters.range === "自定义";
    dates.hidden = !custom;
    const found = filterEntries(app.entries, custom ? filters : { ...filters, ...preset() });
    const filtered = (["range", "type", "category", "keyword"] as const).some((key) => filters[key] !== NO_FILTER[key]);
    results.replaceChildren(
      h("div", { class: "row found" }, h("p", { class: "hint" }, [`共 ${found.length} 笔`, sumText(found)].filter(Boolean).join(" · ")),
        filtered && h("button", { type: "button", class: "link", onclick: () => { clearFilters(); void app.reload(); } }, "清空条件")),
      found.length ? entryList(app, found.slice(0, limit), found)
        : h("p", { class: "empty" }, app.entries.length ? "没有符合条件的账单，换个条件试试。" : "还没有账单，去首页记一笔吧。"),
      ...(found.length > limit ? [h("button", { type: "button", onclick: () => { limit += PAGE; update(); } }, "显示更多")] : []),
      ...(found.length && !filtered ? [h("p", { class: "hint" }, "点一下修改，长按可以快速删除")] : []));
  };
  const set = (key: keyof typeof filters, value: string) => {
    // 换成自定义时，从刚才看的那段时间开始改
    if (key === "range" && value === "自定义") {
      Object.assign(filters, preset());
      from.value = filters.from;
      to.value = filters.to;
    }
    Object.assign(filters, { [key]: value });
    limit = PAGE;
    update();
  };
  /** 选了条件的下拉框会变色，免得忘了正在筛选 */
  const picker = (key: "range" | "type" | "category", label: string, options: readonly string[]) => {
    const box = select(options, filters[key], { "aria-label": label, onchange: () => { set(key, box.value); mark(); } });
    const mark = () => box.classList.toggle("on", box.value !== NO_FILTER[key]);
    for (const option of box.options) if (option.value === NO_FILTER[key]) option.textContent = `全部${label}`;
    mark();
    return box;
  };
  const day = (key: "from" | "to", label: string) => {
    const input = h("input", { type: "date", value: filters[key], "aria-label": label, onchange: () => set(key, input.value) });
    return input;
  };
  const from = day("from", "开始日期");
  const to = day("to", "结束日期");
  const dates = h("div", { class: "filters" }, from, h("span", {}, "至"), to);
  const keyword = h("input", { type: "search", placeholder: "搜备注、商户、金额", value: filters.keyword, "aria-label": "关键词", oninput: () => set("keyword", keyword.value) });
  const pickers = h("div", { class: "filters thirds" }, picker("range", "时间", [...PRESETS, "自定义"]), picker("type", "收支", ["", "支出", "收入"]), picker("category", "分类", ["", ...CATEGORIES]));
  update();

  return h("section", {}, h("h1", {}, "账单"), keyword, pickers, dates, results);
}
