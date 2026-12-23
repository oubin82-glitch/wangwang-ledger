import { describe, expect, it } from "vitest";
import { readBill } from "../src/importer";
import { parseText } from "../src/parser";
import { looksLikeQuestion, understand } from "../src/query/parse";
import { runQuery } from "../src/query/run";
import { mayBeCleared } from "../src/ui/install";
import { filterEntries } from "../src/ui/list";
import { entry } from "./helpers";

const TODAY = "2026-12-22";
const summary = async (text: string) => {
  const { drafts, confirm } = await parseText(text, TODAY, null);
  return { got: drafts.map((d) => `${(d.amountCents ?? 0) / 100}${d.category}`).join("+"), confirm };
};

describe("数字后面的字属于下一个词时，不能漏记", () => {
  it.each([
    ["早饭5块午饭20晚饭30", "5餐饮+20餐饮+30餐饮"], ["早餐8包子5", "8餐饮+5餐饮"], ["早餐8日用品20", "8餐饮+20购物"],
    ["地铁4月饼50", "4交通+50餐饮"], ["打车20点外卖30", "20交通+30餐饮"], ["打车15回家吃饭30", "15交通+30餐饮"],
    ["奶茶15路费20", "15餐饮+20交通"], ["午饭25支付宝付的", "25餐饮"], ["午饭20晚上吃面30", "20餐饮+30餐饮"],
  ])("%s", async (text, want) => expect(await summary(text)).toEqual({ got: want, confirm: [] }));

  it.each([
    ["住酒店2晚500", "500居住"], ["住宿3晚上600块", "600居住"], ["7-11买饭团12", "12餐饮"], ["早餐吃了3个包子6块", "6餐饮"],
    ["地铁3号线5块", "5交通"], ["上午10点打车30", "30交通"],
  ])("真正的数量和时间仍然不算金额：%s", async (text, want) => expect(await summary(text)).toEqual({ got: want, confirm: [] }));
});

describe("日常说法", () => {
  it.each([
    ["中午吃面18", "18餐饮"], ["买了3瓶水10块", "10餐饮"], ["麻辣烫25", "25餐饮"], ["打的回家40", "40交通"], ["买双鞋399", "399购物"],
    ["买本书45", "45学习"], ["理发35", "35其他"], ["洗衣服20", "20其他"], ["看牙300", "300医疗"], ["随份子600", "600人情"], ["买苹果15", "15餐饮"],
  ])("%s", async (text, want) => expect(await summary(text)).toEqual({ got: want, confirm: [] }));

  it.each(["买游泳衣150", "买粥锅200", "买羽毛球拍200", "买水笔5", "买苹果充电器50"])("容易误伤的不会按食物、娱乐直接入库：%s", async (text) => {
    const { got, confirm } = await summary(text);
    expect(got).not.toMatch(/餐饮|娱乐/);
    expect(confirm.length > 0 || /购物|学习$/.test(got)).toBe(true);
  });

  it("卖二手、稿费算收入", async () => {
    for (const text of ["卖二手手机800", "收到稿费500"]) expect((await parseText(text, TODAY, null)).drafts[0].type).toBe("收入");
  });
});

describe("选错文件时说清楚怎么办", () => {
  it.each([["坏的.xlsx", "重新导出"], ["微信账单.zip", "解压"], ["照片.jpg", "只支持"]])("%s", async (name, words) => {
    await expect(readBill(new File(["not a zip"], name))).rejects.toThrow(words);
  });
});

describe("找账单和防丢失提醒", () => {
  it("能按商户、金额、分类找", () => {
    const list = [entry({ note: "a", merchant: "某某超市", amountCents: 8650 }), entry({ note: "b", category: "交通" })];
    const find = (keyword: string) => filterEntries(list, { from: "", to: "", category: "", keyword }).map((e) => e.note);
    expect([find("超市"), find("86.5"), find("交通"), find("没有")]).toEqual([["a"], ["a"], ["b"], []]);
  });
  it("只在苹果手机的浏览器里提醒，桌面版和安卓不提醒", () => {
    const iphone = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", platform: "iPhone", maxTouchPoints: 5 };
    expect(mayBeCleared(iphone)).toBe(true);
    expect(mayBeCleared({ ...iphone, standalone: true })).toBe(false);
    expect(mayBeCleared({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
    expect(mayBeCleared({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 0 })).toBe(false);
    expect(mayBeCleared({ userAgent: "Android 15", platform: "Linux armv8l", maxTouchPoints: 5 })).toBe(false);
  });
});

describe("吃的喝的", () => {
  it.each(["吃面18", "吃了碗面18", "吃碗面18", "吃了一碗面18块", "一碗面18", "面18", "吃了面18", "吃个面18", "吃刀削面18", "吃热干面18", "吃了个饭18", "喝了杯东西18"])(
    "%s 第一次就认得", async (text) => expect(await summary(text)).toEqual({ got: "18餐饮", confirm: [] }));
  it.each([["吃药20", "20医疗"], ["吃完去唱歌200", "200娱乐"], ["打车去吃20", "20交通"], ["买双吃饭筷子20", "20null"]])("有别的线索时听别的：%s", async (text, want) =>
    expect((await summary(text)).got).toBe(want));
  it("以前改过分类的，仍然听你的", async () => {
    const rules = [{ keyword: "刀削面", type: "支出" as const, category: "人情" as const, updatedAt: 1 }];
    expect((await parseText("吃刀削面18", TODAY, null, rules)).drafts[0].category).toBe("人情");
  });
});

describe("只说东西和金额", () => {
  it.each([
    ["热干面6", "餐饮"], ["肥肠粉13", "餐饮"], ["卤肉饭19.8", "餐饮"], ["烤鱼118", "餐饮"], ["钵钵鸡32", "餐饮"], ["鸭脖26", "餐饮"], ["肉夹馍9", "餐饮"],
    ["牛仔裤159", "购物"], ["保温杯89", "购物"], ["咖啡机899", "购物"], ["洗面奶69", "购物"], ["奶粉268", "购物"], ["给猫买罐头68", "购物"],
    ["大巴25", "交通"], ["民宿380", "居住"], ["手机套餐59", "居住"], ["原神充值30", "娱乐"], ["布洛芬28", "医疗"], ["胃药35", "医疗"], ["钢琴课200", "学习"], ["美甲168", "其他"],
  ])("%s → %s", async (text, want) => {
    const { got, confirm } = await summary(text);
    expect([got.replace(/^[\d.]+/, ""), confirm]).toEqual([want, []]);
  });
  it.each(["外面30", "一箱60", "三盒45", "这笔300", "结果花了50", "效果图200", "买断版权30"])("词尾像、其实不是东西的，先问：%s", async (text) =>
    expect((await summary(text)).confirm).not.toEqual([]));
  it.each([["打车去医院30", "交通"], ["在医院吃饭20", "餐饮"], ["回酒店打车30", "交通"]])("地点不算花钱的内容：%s", async (text, want) =>
    expect(await summary(text)).toEqual({ got: `${text.match(/\d+/)![0]}${want}`, confirm: [] }));
  it("先说钱、后说事", async () => expect(await summary("花了35，午饭")).toEqual({ got: "35餐饮", confirm: [] }));
  it("微信红包发出去的是支出", async () => expect((await parseText("微信红包发了50", TODAY, null)).drafts[0].type).toBe("支出"));
});

describe("单价和次数", () => {
  it.each([["两杯奶茶每杯15", 30], ["奶茶15一杯买了两杯", 30], ["买苹果5斤，4块一斤", 20], ["3瓶水每瓶2.5", 7.5], ["包子2块一个买了3个", 6]])(
    "%s 按乘好的 %s 元填，并先问", async (text, want) => {
      const { drafts, confirm } = await parseText(text, TODAY, null);
      expect([drafts.length, drafts[0].amountCents]).toEqual([1, want * 100]);
      expect(confirm.join()).toContain("算的");
    });
  it.each(["早晚地铁各4块", "周一到周三午饭每天15"])("说不清几次的，先问：%s", async (text) => expect((await summary(text)).confirm).not.toEqual([]));
  it.each(["一杯奶茶15", "奶茶15块一杯"])("只有一份时直接记：%s", async (text) => expect(await summary(text)).toEqual({ got: "15餐饮", confirm: [] }));
});

describe("一句话里有好几个数字", () => {
  it.each([
    ["洗发水满100减20花了80", "80购物"], ["原价50优惠完35的洗发水", "35购物"], ["买双鞋399打折后299", "299购物"], ["鞋子原价399，折后299", "299购物"],
    ["吃饭花了100找了20", "80餐饮"], ["给了50找回12买水果", "38餐饮"], ["聚餐260我出一半", "130餐饮"], ["聚餐25.5，我付一半", "12.75餐饮"],
    ["今天花了50块买菜和30块打车", "50餐饮+30交通"], ["买菜50 打车30 奶茶15", "50餐饮+30交通+15餐饮"], ["早餐8块打车25", "8餐饮+25交通"],
    ["买纸巾19.9包邮", "19.9购物"], ["买包子5", "5餐饮"], ["买花50", "50购物"], ["买花生12", "12餐饮"],
    ["给妈妈转了500", "500人情"], ["给妈妈买衣服299", "299购物"], ["卖旧书收入30", "30其他"],
  ])("%s", async (text, want) => expect((await summary(text)).got).toBe(want));
  it("型号留在备注里", async () => {
    const { drafts } = await parseText("买手机iPhone15原价5000到手4500", TODAY, null);
    expect(drafts).toMatchObject([{ amountCents: 450000, note: "买手机iPhone15" }]);
  });
  it.each(["聚餐260我出一半", "想吃火锅200", "给妈妈转了500", "鞋子300打8折", "吃饭花了100找了20", "买双鞋399打折后299"])("%s 要先问一下", async (text) =>
    expect((await summary(text)).confirm).not.toEqual([]));
});

describe("日期说法", () => {
  it.each([
    ["一周前理发30", "2026-12-15"], ["两周前体检500", "2026-12-08"], ["12/20买菜30", "2026-12-20"], ["12-20买菜30", "2026-12-20"],
    ["12/25买菜30", "2025-12-25"], ["12.20 买菜 30", "2026-12-20"], ["11.30电影票45", "2026-11-30"], ["买菜30 12-20", "2026-12-20"], ["7-11买饭团12", TODAY], ["10-12点停车15元", TODAY], ["打车大概25-30块", TODAY],
  ])("%s 是 %s", async (text, date) => expect((await parseText(text, TODAY, null)).drafts[0].date).toBe(date));
  it.each(["12.20", "买菜12.20", "9.9奶茶和8.8咖啡"])("这里的小数是价钱：%s", async (text) =>
    expect((await parseText(text, TODAY, null)).drafts[0]).toMatchObject({ date: TODAY, amountCents: text.startsWith("9") ? 990 : 1220 }));
  it("一个月前说不准是哪天，要确认", async () => {
    expect((await parseText("一个月前买书30", TODAY, null)).confirm).toContain("日期不明确");
  });
});

describe("金额可能要算、可能有歧义时，先问用户", () => {
  it("八点五元按 8.5 元填好，但要确认", async () => {
    const { drafts, confirm } = await parseText("早餐八点五元", TODAY, null);
    expect(drafts[0].amountCents).toBe(850);
    expect(confirm.length).toBeGreaterThan(0);
  });
  it.each(["包子2块一个买了3个", "奶茶15元一杯买了两杯", "朋友还我打车钱30"])("%s", async (text) =>
    expect((await parseText(text, TODAY, null)).confirm.length).toBeGreaterThan(0));
  it("只说单价、没说数量的照常入库", async () => expect((await parseText("奶茶15块一杯", TODAY, null)).confirm).toEqual([]));
  it.each(["妈妈给我200", "朋友还我100", "退款35", "利息2.3", "抢红包3.5"])("%s 默认是收入", async (text) =>
    expect((await parseText(text, TODAY, null)).drafts[0].type).toBe("收入"));
});

describe("查账问法", () => {
  const list = [
    entry({ note: "奶茶", date: "2026-12-05", amountCents: 1500 }), entry({ note: "奶茶", date: "2026-12-12", amountCents: 1800 }),
    entry({ note: "理发", category: "其他", date: "2026-10-03", amountCents: 3000 }), entry({ note: "理发", category: "其他", date: "2026-08-01", amountCents: 9900 }),
    entry({ note: "地铁", category: "交通", date: "2026-12-10", amountCents: 600 }),
    entry({ note: "工资", category: "工资", type: "收入", date: "2026-12-10", amountCents: 500000 }),
  ];
  const ask = async (text: string) => {
    expect(looksLikeQuestion(text)).toBe(true);
    const { query } = await understand(text, TODAY, list, null);
    return { query, answer: runQuery(query, list, TODAY) };
  };

  it("奶茶喝了几次", async () => expect((await ask("奶茶喝了几次")).answer.entries).toHaveLength(2));
  it.each(["12月1号到12月10号花了多少", "12月1号到10号花了多少", "12月1日至10日花了多少"])("日期范围：%s", async (text) => {
    const { query, answer } = await ask(text);
    expect([query.from, query.to, answer.totalCents]).toEqual(["2026-12-01", "2026-12-10", 2100]);
  });
  it("范围写反了不硬答", async () => { await expect(ask("12月10号到12月1号花了多少")).rejects.toThrow("没看懂"); });
  it.each(["上次理发是什么时候", "最近一次理发是什么时候", "我上次什么时候理发"])("%s：查全部时间，给最近的一次", async (text) => {
    const { query, answer } = await ask(text);
    expect([query.metric, answer.entries[0].date]).toEqual(["最近一次", "2026-10-03"]);
  });
  it.each<[string, number]>([["这个月花在交通上多少钱", 600], ["这个月吃了多少钱", 3300]])("%s", async (text, cents) =>
    expect((await ask(text)).answer.totalCents).toBe(cents));
  it("账单写“电影票”，问“看电影”也找得到", async () => {
    const tickets = [entry({ note: "电影票", category: "娱乐", date: "2026-12-02" })];
    const { query } = await understand("上次看电影是什么时候", TODAY, tickets, null);
    expect(runQuery(query, tickets, TODAY).entries).toHaveLength(1);
  });
  it("存了多少就是结余", async () => expect((await ask("这个月存了多少钱")).query.metric).toBe("结余"));
  it.each(["花得最多的是哪一类", "钱都花到哪去了", "这个月钱都花在哪了"])("%s：分类排行", async (text) =>
    expect((await ask(text)).query.metric).toBe("分类排行"));
  it("问预算时告诉去哪看", async () => { await expect(ask("预算还剩多少")).rejects.toThrow("本月预算"); });
  it.each(["多少有点贵的咖啡30", "最贵的一次理发200", "买了几本书80", "去看看爸妈打车50"])("这是记账，不是提问：%s", (text) =>
    expect(looksLikeQuestion(text)).toBe(false));
});
