/** 首页的预算、固定支出提醒、常用账单，以及设置页里对应的卡片 */
import {
  budgetStatus, dueBills, frequentBills, handledBefore, type Budget, type BudgetLine, type DueBill, type FixedBill,
} from "../plan";
import { CATEGORIES, type Category, type Entry } from "../types";
import { countsIn, today, type App } from "./app";
import { field, h, money, select, toast } from "./dom";
import { parseAmountInput } from "./form";
import { categoryIcon } from "./icons";
import { savedToast } from "./saved";

const SPEND_CATEGORIES = CATEGORIES.filter((c) => c !== "工资");
const short = (cents: number) => String(cents / 100);

type NewEntry = Pick<Entry, "amountCents" | "type" | "category" | "date" | "note">;
const toEntry = (bill: NewEntry, counted = true, id: string = crypto.randomUUID()): Entry => {
  const now = Date.now();
  const { amountCents, type, category, date, note } = bill;
  return { id, amountCents, type, category, date, note, source: "手动", parser: "无", counted, edited: false, createdAt: now, updatedAt: now };
};

async function saveFixed(app: App, fixed: FixedBill[]): Promise<void> {
  await app.ledger.setMeta("fixedBills", fixed);
  await app.reload();
}

// ---------- 首页 ----------

function dueCard(app: App, { bill, date, maybeRecorded }: DueBill): HTMLElement {
  const month = date.slice(0, 7);
  const handle = async (record: boolean) => {
    const before = app.fixed;
    // 编号固定，连点两下或恢复备份都不会记成两笔
    const entry = toEntry({ ...bill, type: "支出", date }, countsIn(app, bill.note, "支出"), `fixed-${bill.id}-${month}`);
    if (record) await app.ledger.put([entry]);
    await saveFixed(app, before.map((f) => (f.id === bill.id ? { ...f, handled: month } : f)));
    const undo = async () => {
      if (record) await app.ledger.remove([entry.id]);
      await saveFixed(app, before);
    };
    if (record) savedToast(app, [entry], "", undo);
    else toast(`${bill.note}这个月不再提醒`, { label: "撤销", run: () => void undo() });
  };
  return h("div", { class: "due" }, categoryIcon(bill.category),
    h("span", { class: "note" }, `${bill.note} ${money(bill.amountCents)} 元`,
      h("small", {}, `${date} 到期${maybeRecorded ? "。附近有一笔同样金额的，可能已经记过" : ""}`)),
    h("button", { type: "button", class: "link", onclick: () => handle(false) }, "跳过"),
    h("button", { type: "button", class: "primary", onclick: () => handle(true) }, "记上"));
}

export function dueList(app: App): HTMLElement | null {
  const due = dueBills(app.fixed, app.entries, today());
  return due.length ? h("div", { class: "due-list", role: "group", "aria-label": "到期的固定支出" }, due.map((d) => dueCard(app, d))) : null;
}

export function frequentRow(app: App): HTMLElement | null {
  const bills = frequentBills(app.entries, today());
  if (!bills.length) return null;
  let saving = false;
  return h("div", { class: "frequent", role: "group", "aria-label": "常用账单，点一下直接记到今天" },
    h("p", { class: "hint" }, "常用，点一下直接记到今天"),
    h("div", { class: "chips" }, bills.map((bill) => {
      const counted = countsIn(app, bill.note, bill.type);
      return h("button", { type: "button", onclick: async () => {
        if (saving) return;
        saving = true;
        const entry = toEntry({ ...bill, date: today() }, counted);
        await app.ledger.put([entry]);
        await app.reload();
        savedToast(app, [entry], "", async () => { await app.ledger.remove([entry.id]); await app.reload(); });
      } }, categoryIcon(bill.category), `${bill.note} ${bill.type === "收入" && counted ? "+" : ""}${short(bill.amountCents)}`);
    })));
}

const leftText = ({ left }: BudgetLine) => (left >= 0 ? `还剩 ${money(left)}` : `超出 ${money(-left)}`);
const bar = ({ limit, spent }: BudgetLine) => h("span", { class: spent > limit ? "meter over" : "meter", "aria-hidden": "true" },
  h("i", { style: `width:${Math.min(100, (spent / limit) * 100)}%` }));

export function budgetCard(app: App): HTMLElement | null {
  const status = budgetStatus(app.budget, app.entries, today());
  if (!status) return null;
  const { total, categories, daysLeft, perDay } = status;
  return h("div", { class: "card budget" },
    total && h("div", { class: "row" }, h("h2", {}, "本月预算"),
      h("strong", { class: total.left < 0 ? "over" : "" }, `${leftText(total)} 元`)),
    total && bar(total),
    total && h("p", { class: "hint" }, `已花 ${money(total.spent)}，共 ${money(total.limit)} 元。` +
      (total.left > 0 ? `还有 ${daysLeft} 天（含今天），平均每天可用 ${money(perDay)} 元` : "这个月的预算已经用完")),
    !total && h("h2", {}, "本月分类预算"),
    categories.length ? h("ul", {}, categories.map((c) => h("li", {},
      h("span", { class: "bar-name" }, categoryIcon(c.category), c.category), bar(c),
      h("span", { class: c.left < 0 ? "bar-value over" : "bar-value" }, leftText(c))))) : null);
}

// ---------- 设置页 ----------

export function budgetSettings(app: App): HTMLElement {
  const amountInput = (cents: number | null | undefined) =>
    h("input", { inputmode: "decimal", autocomplete: "off", placeholder: "不设置", value: cents ? short(cents) : "" });
  const total = amountInput(app.budget?.total);
  const inputs = new Map<Category, HTMLInputElement>(SPEND_CATEGORIES.map((c) => [c, amountInput(app.budget?.categories[c])]));
  const error = h("p", { class: "error", role: "alert" });

  const save = async () => {
    const budget: Budget = { total: null, categories: {} };
    const read = (input: HTMLInputElement, name: string): number | null => {
      if (!input.value.trim()) return null;
      const cents = parseAmountInput(input.value);
      if (cents === null) throw new Error(`${name}的金额不对，请填大于 0 的数字，最多两位小数`);
      return cents;
    };
    try {
      budget.total = read(total, "每月总预算");
      for (const [category, input] of inputs) {
        const cents = read(input, category);
        if (cents !== null) budget.categories[category] = cents;
      }
    } catch (problem) {
      error.textContent = (problem as Error).message;
      return;
    }
    const empty = budget.total === null && !Object.keys(budget.categories).length;
    await app.ledger.setMeta("budget", empty ? null : budget);
    await app.reload();
    toast(empty ? "已清除预算" : "预算已保存，在首页查看");
  };

  return h("div", { class: "card" }, h("h2", {}, "每月预算"),
    h("p", { class: "hint" }, "设置后，首页会显示还剩多少、平均每天能花多少。留空就是不设置。"),
    field("每月总预算（元）", total),
    h("details", { open: Object.keys(app.budget?.categories ?? {}).length > 0 }, h("summary", {}, "分类预算"),
      h("div", { class: "grid" }, [...inputs].map(([category, input]) => field(category, input)))),
    error, h("div", { class: "actions" }, h("button", { type: "button", class: "primary", onclick: save }, "保存预算")));
}

export function fixedSettings(app: App): HTMLElement {
  const note = h("input", { maxlength: 30, placeholder: "例如：房租", autocomplete: "off" });
  const amount = h("input", { inputmode: "decimal", placeholder: "0.00", autocomplete: "off" });
  const category = select(["", ...SPEND_CATEGORIES], "");
  const day = select(Array.from({ length: 31 }, (_, i) => String(i + 1)), String(Number(today().slice(8))));
  const error = h("p", { class: "error", role: "alert" });

  const add = async (event: Event) => {
    event.preventDefault();
    const cents = parseAmountInput(amount.value);
    error.textContent = !note.value.trim() ? "请填写名称" : cents === null ? "请填写金额，最多两位小数" : !category.value ? "请选择分类" : "";
    if (error.textContent) return;
    await saveFixed(app, [...app.fixed, {
      id: crypto.randomUUID(), note: note.value.trim(), category: category.value as Category,
      amountCents: cents!, day: Number(day.value), handled: handledBefore(Number(day.value), today()),
    }]);
    toast("已添加，到日子会在首页提醒");
  };

  return h("div", { class: "card" }, h("h2", {}, "固定支出"),
    h("p", { class: "hint" }, "房租、会员这类每月都有的，到日子打开记账本，首页会提醒，点“记上”才入库。"),
    app.fixed.length ? h("ul", { class: "rules" }, app.fixed.map((f) => h("li", {},
      categoryIcon(f.category),
      h("span", { class: "note" }, `${f.note} ${money(f.amountCents)} 元`, h("small", {}, `每月 ${f.day} 日 · ${f.category}`)),
      h("button", { type: "button", class: "link", "aria-label": `删除固定支出“${f.note}”`, onclick: async () => {
        const before = app.fixed;
        await saveFixed(app, before.filter((x) => x.id !== f.id));
        toast(`已删除“${f.note}”，已记的账单不受影响`, { label: "撤销", run: () => void saveFixed(app, before) });
      } }, "删除")))) : null,
    h("form", { onsubmit: add },
      h("div", { class: "grid" }, field("名称", note), field("金额（元）", amount), field("分类", category), field("每月几号", day)),
      h("p", { class: "hint" }, "当月没有这一天时，按月底算。"),
      error, h("button", { type: "submit" }, "添加")));
}
