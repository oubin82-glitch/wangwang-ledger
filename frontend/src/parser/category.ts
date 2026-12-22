import type { Category, TxType } from "../types";

/** 强关键词：出现就能确定分类 */
const STRONG: Partial<Record<Category, string[]>> = {
  餐饮: ["早餐", "早饭", "早点", "午餐", "午饭", "中饭", "晚餐", "晚饭", "夜宵", "宵夜", "吃饭", "聚餐", "外卖", "火锅", "烧烤", "奶茶", "咖啡", "饮料", "零食", "水果", "买菜", "面包", "蛋糕", "包子", "米线", "面条", "食堂", "餐厅", "小吃", "瑞幸", "星巴克", "麦当劳", "肯德基", "饿了么", "餐饮", "美食", "饭店", "茶饮", "串串", "快餐", "爆米花"],
  交通: ["打车", "出租车", "滴滴", "地铁", "公交", "高铁", "火车票", "机票", "加油", "停车", "过路费", "共享单车", "骑车", "车票", "高德", "顺风车", "交通出行", "哈啰", "充电桩"],
  购物: ["衣服", "裤子", "鞋子", "买鞋", "外套", "化妆品", "护肤品", "洗发水", "纸巾", "日用品", "牙膏", "手机壳", "耳机", "键盘", "家电", "服饰", "日用百货", "数码"],
  居住: ["房租", "水费", "电费", "燃气费", "水电", "物业费", "宽带", "话费", "酒店", "住宿", "充值缴费", "暖气费"],
  娱乐: ["电影", "游戏", "KTV", "唱歌", "演唱会", "门票", "视频会员", "音乐会员", "剧本杀", "旅游", "健身", "台球", "网吧"],
  医疗: ["看病", "买药", "医院", "挂号", "体检", "药店", "牙医", "感冒药", "药房", "医疗"],
  学习: ["买书", "课程", "网课", "培训", "考试", "报名费", "学费", "文具", "教材", "书店", "教育"],
  人情: ["红包", "份子钱", "随礼", "礼金", "礼物", "请客", "孝敬"],
  工资: ["工资", "薪水", "奖金", "年终奖", "薪资"],
};

/** 弱关键词：只说明在哪买的，没有强关键词时才用 */
const WEAK: Partial<Record<Category, string[]>> = {
  餐饮: ["美团"],
  购物: ["超市", "便利店", "淘宝", "京东", "拼多多", "天猫", "网购", "商场"],
};

function match(text: string, table: Partial<Record<Category, string[]>>): Category[] {
  const hits: { category: Category; start: number; end: number }[] = [];
  for (const [category, words] of Object.entries(table)) {
    for (const word of words) {
      const start = text.toLowerCase().indexOf(word.toLowerCase());
      if (start >= 0) hits.push({ category: category as Category, start, end: start + word.length });
    }
  }
  // “视频会员”里如果还命中了更短的词，以长的为准
  const kept = hits.filter((a) => !hits.some((b) =>
    b !== a && b.start <= a.start && b.end >= a.end && b.end - b.start > a.end - a.start));
  return [...new Set(kept.map((hit) => hit.category))];
}

/** 返回命中的分类。正好一个才算明确，多个说明有歧义。 */
export function matchCategories(text: string): Category[] {
  const strong = match(text, STRONG);
  return strong.length ? strong : match(text, WEAK);
}

const INCOME = /工资|薪水|薪资|奖金|年终奖|收到|收入|进账|到账|赚了|赚到|卖了|卖掉|领了|抢到|给我.{0,4}红包/;
const PAY_OUT = /(?<!给我)(?:发了?红包|包了?红包)|给(?!我).{0,6}红包|送/;

/** 返回收支方向；说不清时为 null（例如只说“红包 200”） */
export function detectType(text: string, category: Category | null): TxType | null {
  const income = INCOME.test(text);
  const payOut = PAY_OUT.test(text);
  if (income && payOut) return null;
  if (income) return "收入";
  if (category === "人情" && text.includes("红包") && !payOut) return null;
  return "支出";
}
