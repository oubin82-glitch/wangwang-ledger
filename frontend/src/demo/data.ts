/** 演示模式用的数据，全部虚构。 */
import { addDays } from "../parser/date";
import type { Fallback } from "../parser";
import type { Category, Draft, Entry, TxType } from "../types";

type Sample = [every: number, offset: number, yuan: number, category: Category, note: string, type?: TxType];

/** 每隔 every 天出现一次，从今天往前推 offset 天开始 */
const SAMPLES: Sample[] = [
  [1, 0, 8, "餐饮", "早餐"],
  [1, 0, 22, "餐饮", "午饭"],
  [2, 1, 28, "餐饮", "晚饭"],
  [2, 0, 6, "交通", "地铁"],
  [5, 2, 24.5, "交通", "打车"],
  [6, 3, 18, "餐饮", "奶茶"],
  [9, 4, 86, "餐饮", "和朋友吃火锅"],
  [11, 5, 129, "购物", "日用品"],
  [14, 6, 45, "娱乐", "电影票"],
  [20, 8, 39.9, "学习", "买书"],
  [26, 11, 62, "医疗", "买药"],
  [30, 7, 50, "居住", "话费"],
  [30, 12, 1500, "居住", "房租"],
  [30, 13, 6200, "工资", "工资", "收入"],
  [40, 15, 200, "人情", "朋友生日礼物"],
  [35, 9, 60, "其他", "卖闲置", "收入"],
];

export function demoEntries(today: string, now: number): Entry[] {
  const entries: Entry[] = [];
  SAMPLES.forEach(([every, offset, yuan, category, note, type = "支出"], s) => {
    for (let ago = offset; ago < 90; ago += every) {
      // 日常开销加一点固定的起伏，看起来不至于每天一样
      const wobble = every <= 6 ? ((ago * 7 + s * 3) % 5) - 2 : 0;
      entries.push({
        id: `demo-${s}-${ago}`, amountCents: Math.round((yuan + wobble) * 100), type, category,
        date: addDays(today, -ago), note, source: "一句话", parser: "预设", counted: true, edited: false,
        createdAt: now - ago * 86400000 - s * 1000, updatedAt: now,
      });
    }
  });
  return entries;
}

const draft = (yuan: number | null, category: Category, date: string, note: string, type: TxType = "支出"): Draft =>
  ({ amountCents: yuan === null ? null : Math.round(yuan * 100), type, category, date, note });

/** 规则处理不了的例句，演示模式直接给出预先写好的结果，不调用大模型 */
const PRESETS: Record<string, (today: string) => Draft[]> = {
  "4个人吃火锅一共320，AA": (today) => [draft(80, "餐饮", today, "四人吃火锅")],
  "打车去医院花了三十五块五": (today) => [draft(35.5, "交通", today, "打车去医院")],
};

export const QUESTIONS = ["上个月吃饭花了多少", "这个月钱都花在哪了"];
export const DEMO_EXAMPLES = ["昨天和同事吃饭 AA 80 元", "早餐 8 块，打车 25", ...Object.keys(PRESETS), "昨天打车", ...QUESTIONS];
export const EXAMPLES = ["昨天和同事吃饭 AA 80 元", "早餐 8 块，打车 25", "发工资 8000"];

export const demoFallback: Fallback = async (text, today) => {
  const preset = PRESETS[text.trim()];
  if (!preset) throw new Error("演示模式不调用大模型，复杂的句子只支持示例");
  return { drafts: preset(today), parser: "预设" };
};
