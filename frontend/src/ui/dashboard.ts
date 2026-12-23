import type { ECharts } from "echarts/core";
import { dayName, daysBetween, isValidDate } from "../parser/date";
import { buildInsights, type Insights } from "../stats/insights";
import { byCategory, inRange, PRESETS, presetRange, totals, trend, type Preset, type Range } from "../stats/summary";
import type { Category, TxType } from "../types";
import { today, type App } from "./app";
import { categoryBars } from "./bars";
import { choice, h, money, toast } from "./dom";
import { editEntry, showInList } from "./list";

const state: { preset: Preset | "自定义"; custom: Range; type: TxType; unit: "日" | "月" } = {
  preset: "本月", custom: { from: "", to: "" }, type: "支出", unit: "日",
};

let chart: ECharts | null = null;
let observer: ResizeObserver | null = null;

export function disposeCharts(): void {
  observer?.disconnect();
  chart?.dispose();
  chart = observer = null;
}

const shortDates = (r: Range) => (r.from === r.to ? r.from : `${r.from} 至 ${r.to}`);

const link = (label: string, run: () => void) => h("button", { type: "button", class: "link", onclick: run }, label);

/** 把结论写成句子，并写明对比的日期 */
function insightCard(app: App, found: Insights, open: (category: Category) => void): HTMLElement | null {
  const { type, preset } = state;
  const { comparison, currentCents, previousCents, driver } = found;
  const before = { 本月: "上月同期", 上月: "前一个月", 近30天: "再往前 30 天", 今年: "去年同期", 全部: "", 自定义: "前一段同样天数" }[preset];
  const lines: (string | HTMLElement)[][] = [];
  if (found.reason) lines.push([found.reason]);
  else if (comparison) {
    const diff = currentCents - previousCents;
    const rate = previousCents ? `（${diff > 0 ? "+" : "−"}${Math.abs((diff / previousCents) * 100).toFixed(1)}%）` : "";
    lines.push([diff === 0 ? `${type}和${before}一样，都是 ${money(currentCents)} 元`
      : `${type}比${before}${diff > 0 ? "多" : "少"} ${money(Math.abs(diff))} 元${rate}`]);
    if (driver) {
      lines.push([`变化最大的是${driver.category}，${driver.diffCents > 0 ? "多" : "少"}了 ${money(Math.abs(driver.diffCents))} 元`,
        link("看这几笔", () => open(driver.category))]);
    }
  }
  for (const { entry, medianCents, times } of found.unusual) {
    // 也可能是金额记错了，点开就能改
    lines.push([`${dayName(entry.date, today())}的“${entry.note || entry.category}”${money(entry.amountCents)} 元，` +
      `约是平时${entry.category}单笔（${money(medianCents)} 元）的 ${times.toFixed(1)} 倍`, link("看这笔", () => void editEntry(app, entry))]);
  }
  if (!lines.length) return null;
  return h("div", { class: "card insights" }, h("h2", {}, "结论"), h("ul", {}, lines.map((line) => h("li", {}, line))),
    comparison && !found.reason && h("p", { class: "hint" },
      `对比：${shortDates(comparison.current)}，${before} ${shortDates(comparison.previous)}${comparison.partial ? "。本期还没过完，只比到今天" : ""}`));
}

export async function renderDashboard(app: App): Promise<HTMLElement> {
  const root = h("section", {});

  const draw = () => {
    disposeCharts();
    const range = state.preset === "自定义" ? state.custom : presetRange(state.preset, today(), app.entries);
    const list = inRange(app.entries, range);
    const sum = totals(list);
    const aside = app.entries.filter((e) => !e.counted && e.date >= range.from && e.date <= range.to).length;
    const categories = byCategory(list, state.type);
    const points = trend(app.entries, range, state.unit);
    const set = (change: Partial<typeof state>) => { Object.assign(state, change); draw(); };
    const open = (category: Category) => showInList({ range: state.preset, ...range, type: state.type, category });

    const from = h("input", { type: "date", value: range.from, "aria-label": "开始日期" });
    const to = h("input", { type: "date", value: range.to, "aria-label": "结束日期" });
    const applyCustom = () => {
      if (!isValidDate(from.value) || !isValidDate(to.value) || from.value > to.value) return toast("开始日期不能晚于结束日期");
      if (daysBetween(from.value, to.value) > 3660) return toast("时间范围最多 10 年");
      set({ preset: "自定义", custom: { from: from.value, to: to.value } });
    };
    from.onchange = to.onchange = applyCustom;

    const plot = h("div", { class: "plot" });
    root.replaceChildren(h("h1", {}, "看板"),
      choice("时间范围", PRESETS, state.preset as Preset, { pick: (preset) => set({ preset, unit: preset === "今年" || preset === "全部" ? "月" : "日" }) }).element,
      h("div", { class: "filters" }, from, h("span", {}, "至"), to),
      h("div", { class: "tiles" },
        h("div", {}, h("span", {}, "支出"), h("strong", {}, money(sum.expense))),
        h("div", {}, h("span", {}, "收入"), h("strong", {}, money(sum.income))),
        h("div", {}, h("span", {}, "结余"), h("strong", {}, money(sum.balance)))),
      aside ? h("p", { class: "hint" }, `另有 ${aside} 笔不计入收支，没算在内`) : "",
      choice("收支类型", ["支出", "收入"] as const, state.type, { pick: (type) => set({ type }) }).element,
      insightCard(app, buildInsights(app.entries, state.preset, range, state.type, today()), open) ?? "",
      ...(categories.length ? [
        h("h2", {}, `${state.type}分类占比`),
        h("p", { class: "hint" }, "点一类，看是哪几笔"),
        categoryBars(categories, state.type, open),
        h("div", { class: "row" }, h("h2", {}, `${state.type}趋势（元）`),
          choice("统计单位", ["日", "月"] as const, state.unit, { pick: (unit) => set({ unit }) }).element),
        plot,
        h("details", {}, h("summary", {}, "查看数据表"), h("div", { class: "scroll" }, h("table", {},
          h("thead", {}, h("tr", {}, ["日期", "支出", "收入"].map((t) => h("th", {}, t)))),
          h("tbody", {}, points.filter((p) => p.expense || p.income).map((p) =>
            h("tr", {}, h("td", {}, p.label), h("td", {}, money(p.expense)), h("td", {}, money(p.income)))))))),
      ] : [h("p", { class: "empty" }, `这段时间没有${state.type}记录。`)]));

    if (!categories.length) return;
    void import("./charts").then(({ trendChart }) => {
      if (!plot.isConnected) return; // 加载期间已经切走
      chart = trendChart(plot, points, state.type);
      observer = new ResizeObserver(() => chart?.resize());
      observer.observe(plot);
    }).catch(() => { plot.textContent = "图表没有加载出来，请看下面的数据表。"; });
  };

  // 等页面放进文档后再画，图表需要知道容器宽度
  queueMicrotask(draw);
  return root;
}
