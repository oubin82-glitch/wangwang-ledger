/** 只引入用到的图表组件，减小体积。看板页打开时才加载。 */
import { BarChart } from "echarts/charts";
import { AriaComponent, GridComponent, TooltipComponent } from "echarts/components";
import { init, use, type ECharts } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import type { TrendPoint } from "../stats/summary";
import type { TxType } from "../types";
import { money } from "./dom";

use([BarChart, GridComponent, TooltipComponent, AriaComponent, CanvasRenderer]);

const INK = "#5b6b67";
const GRID = "#e3e9e6";
/** 支出、收入各用一个固定颜色，切换时不会混淆 */
export const COLORS: Record<TxType, string> = { 支出: "#0f766e", 收入: "#b45309" };

/** 趋势是“每天多少钱”，用从 0 开始的柱子；一次只看支出或收入，避免工资把日常支出压扁 */
export function trendChart(element: HTMLElement, points: TrendPoint[], type: TxType): ECharts {
  const chart = init(element);
  const values = points.map((p) => (type === "支出" ? p.expense : p.income) / 100);
  chart.setOption({
    animation: false,
    aria: { enabled: true },
    grid: { left: 8, right: 8, top: 16, bottom: 4, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    tooltip: {
      trigger: "axis", axisPointer: { type: "shadow" },
      formatter: (items: { dataIndex: number }[]) => {
        const i = items[0].dataIndex;
        return `${points[i].label}<br>${type} ${money(Math.round(values[i] * 100))} 元`;
      },
    },
    xAxis: {
      type: "category", data: points.map((p) => (p.label.length > 7 ? p.label.slice(5) : p.label)),
      axisTick: { show: false }, axisLine: { lineStyle: { color: GRID } }, axisLabel: { color: INK, hideOverlap: true },
    },
    yAxis: { type: "value", splitNumber: 3, axisLabel: { color: INK }, splitLine: { lineStyle: { color: GRID } } },
    series: [{
      type: "bar", data: values, barMaxWidth: 24, barCategoryGap: "25%",
      itemStyle: { color: COLORS[type], borderRadius: [4, 4, 0, 0] },
    }],
  });
  return chart;
}
