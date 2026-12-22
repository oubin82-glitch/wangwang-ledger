import type { Query } from "../query/parse";
import type { Answer } from "../query/run";
import type { App } from "./app";
import { h, money } from "./dom";
import { categoryIcon } from "./icons";
import { entryList } from "./list";

const SHOWN = 20;

function headline(q: Query, a: Answer): string {
  const count = a.entries.length;
  if (!count) return "没有符合条件的账单";
  switch (q.metric) {
    case "最近一次": return `最近一次是 ${a.entries[0].date}，${money(a.entries[0].amountCents)} 元`;
    case "结余": return `结余 ${money(a.balance.balance)} 元`;
    case "笔数": return `${count} 笔，共 ${money(a.totalCents)} 元`;
    case "日均": return `平均每天 ${money(Math.round(a.totalCents / a.days))} 元`;
    case "最大一笔": return `${money(a.entries[0].amountCents)} 元，${a.entries[0].note || a.entries[0].category}（${a.entries[0].date}）`;
    case "分类排行": return `${a.ranking[0].category}最多，${money(a.ranking[0].cents)} 元`;
    default: return `${q.type} ${money(a.totalCents)} 元，共 ${count} 笔`;
  }
}

function detail(q: Query, a: Answer): HTMLElement | null {
  if (!a.entries.length) return null;
  if (q.metric === "结余") return h("p", {}, `收入 ${money(a.balance.income)} 元，支出 ${money(a.balance.expense)} 元`);
  if (q.metric === "日均") return h("p", {}, `共 ${money(a.totalCents)} 元，按 ${a.days} 天计算，不含还没到的日子`);
  if (q.metric !== "分类排行") return null;
  const max = a.ranking[0].cents;
  return h("ul", { class: q.type === "收入" ? "bars is-income" : "bars" }, a.ranking.map((r) => h("li", {},
    h("span", { class: "bar-name" }, categoryIcon(r.category), r.category),
    h("span", { class: "bar-track" }, h("i", { style: `width:${(r.cents / max) * 100}%` })),
    h("span", { class: "bar-value" }, money(r.cents), h("small", {}, `${(r.share * 100).toFixed(1)}%`)))));
}

/** 查账结果。条件全部列出来，理解错了用户能一眼看出。 */
export function answerCard(app: App, question: string, q: Query, a: Answer, by: "规则" | "模型", close: () => void): HTMLElement {
  return h("div", { class: "card answer", role: "status" },
    h("div", { class: "row" }, h("span", { class: "hint" }, question),
      h("button", { type: "button", class: "link", onclick: close }, "关闭")),
    h("strong", { class: "headline" }, headline(q, a)),
    detail(q, a),
    h("ul", { class: "conditions", "aria-label": "查询条件" }, a.conditions.map((c) => h("li", {}, c))),
    h("p", { class: "hint" }, by === "模型"
      ? "条件由大模型理解，金额由程序计算。条件不对的话，换个说法再问。"
      : "条件由本地规则理解，金额由程序计算。只统计计入收支的账单。"),
    a.entries.length ? h("details", { open: q.metric === "明细" }, h("summary", {}, `查看账单（${a.entries.length}）`),
      entryList(app, a.entries.slice(0, SHOWN)),
      a.entries.length > SHOWN && h("p", { class: "hint" }, `只显示前 ${SHOWN} 笔，全部可在“账单”页筛选查看。`)) : null);
}
