import type { Category } from "../types";
import { h } from "./dom";

const CATEGORY_ICONS: Record<Category, string> = {
  餐饮: "🍜", 交通: "🚕", 购物: "🛍️", 居住: "🏠", 娱乐: "🎬", 医疗: "💊", 学习: "📚", 人情: "🧧", 工资: "💰", 其他: "📌",
};

/** 分类小图标。旁边总有分类文字，所以对读屏软件隐藏。 */
export const categoryIcon = (category: Category) =>
  h("span", { class: "cat", "aria-hidden": "true" }, CATEGORY_ICONS[category]);

const PATHS = {
  home: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  list: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  stats: "M4 20h16M7 16v-5M12 16V6M17 16v-8",
  import: "M12 4v11M7.5 10.5 12 15l4.5-4.5M4 19h16",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3",
  // “旺”字印章：左边“日”，右边“王”
  seal: "M4 5.5h5v13H4zM4 12h5M12.5 5.5h7.5M13 12h6.5M12 18.5h8.5M16.2 5.5v13",
} as const;

export function lineIcon(name: keyof typeof PATHS): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", PATHS[name]);
  svg.append(path);
  return svg;
}
