import { describe, expect, it } from "vitest";
import { parseText } from "../src/parser";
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
    expect(confirm.length > 0 || got.endsWith("购物")).toBe(true);
  });

  it("卖二手、稿费算收入", async () => {
    for (const text of ["卖二手手机800", "收到稿费500"]) expect((await parseText(text, TODAY, null)).drafts[0].type).toBe("收入");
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
