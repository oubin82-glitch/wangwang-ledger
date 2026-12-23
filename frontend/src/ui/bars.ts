import type { Category, TxType } from "../types";
import { h, money } from "./dom";
import { categoryIcon } from "./icons";

/** 分类排行。给了 open 就可以点，看这一类的账单 */
export function categoryBars(
  rows: { category: Category; cents: number; share: number }[], type: TxType, open?: (category: Category) => void,
): HTMLElement {
  return h("ul", { class: type === "收入" ? "bars is-income" : "bars" }, rows.map(({ category, cents, share }) => h("li", {},
    h(open ? "button" : "div", { type: open && "button", onclick: open && (() => open(category)) },
      h("span", { class: "bar-name" }, categoryIcon(category), category),
      h("span", { class: "bar-track" }, h("i", { style: `width:${Math.max(1, (cents / rows[0].cents) * 100)}%` })),
      h("span", { class: "bar-value" }, money(cents), h("small", {}, `${(share * 100).toFixed(1)}%`))))));
}
