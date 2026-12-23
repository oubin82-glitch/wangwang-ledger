import { describe, expect, it } from "vitest";
import { onlyNeedsCategory, parseText } from "../src/parser";
import { detectType } from "../src/parser/flow";

const TODAY = "2026-12-23";
const parse = (text: string) => parseText(text, TODAY, null);

describe("红包是收还是支，看谁给谁", () => {
  it.each([
    "老板给的红包 200", "二姨给的红包 100", "张总给的红包 666", "李老师发的红包 18", "爷爷奶奶给的压岁钱 400", "爸爸和妈妈给的红包 800",
    "公司过年发的红包 88", "老板今天又发红包 20", "舅妈给了我一个红包 200", "姨妈给我塞了个大红包 800", "老公发我红包 520", "朋友给的生日红包 88",
    "收到客户发的红包 200", "抢了个红包 2", "领红包 3", "红包 奶奶给的 500", "我结婚朋友给的红包 800", "看望奶奶，奶奶给红包 500", "发小给的红包 200",
  ])("%s 是收入，不用再问", async (text) => {
    const { drafts, confirm } = await parse(text);
    expect(drafts).toMatchObject([{ type: "收入", category: "人情" }]);
    expect(confirm).toEqual([]);
  });

  it.each([
    "给侄子红包 200", "给老板发的红包 88", "给我爸的红包 500", "给我班主任红包 200", "我给爸妈的红包 800", "我妈生日给红包 500", "领导结婚给红包 800",
    "朋友孩子满月包红包 500", "看望奶奶给红包 500", "去奶奶家给红包 500", "发给老婆的红包 520", "红包给了侄子 200", "给了侄子 200 红包", "群里发红包 10",
    "过年给孩子们发红包 600", "给发小包红包 500", "同事结婚随了红包 500", "买红包袋 8",
  ])("%s 是支出，不用再问", async (text) => {
    const { drafts, confirm } = await parse(text);
    expect(drafts).toMatchObject([{ type: "支出", category: "人情" }]);
    expect(confirm).toEqual([]);
  });

  it.each([
    "红包 200", "老板的红包 88", "过年给的红包 500", "同事结婚发红包 8.8", "开工发红包 88", "老板给大家发红包 200", "我妈给我爸的红包 100", "收到的红包给弟弟 100",
    "奶奶给的红包花了 200", "发的红包被抢了 20", "替老板发红包 200", "想给爸妈包红包 500", "和同事发红包玩 20", "张伟给的红包 200", "给我和老婆的红包 200",
  ])("%s 说不清，先问", async (text) => expect((await parse(text)).confirm).toContain("分不清收入还是支出"));

  it("一句话里有收有支，各算各的", async () => {
    expect((await parse("给奶奶红包500，奶奶给我压岁钱200")).drafts.map((draft) => draft.type)).toEqual(["支出", "收入"]);
  });

  it("重复很多遍的字不会卡住", () => {
    const start = performance.now();
    for (const word of ["妈", "姐", "老板", "去奶奶家", "结婚"]) detectType(`${word.repeat(300)}和给的红包`, ["人情"]);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("别的钱也一样：先看谁给谁，没说的再看是什么钱", () => {
  const unclear = "分不清收入还是支出";

  it.each([
    "收礼金 5000", "朋友给的份子钱 500", "亲戚随的份子 300", "我结婚同事给的礼金 600", "收房租 2000", "房客给的房租 2000", "楼上租客交房租 900", "商铺收租 900",
    "爸妈给的生活费 2000", "家里打来生活费 1500", "老公给的零花钱 300", "老公给的 1000", "妈妈转了 500", "老板给了我 100", "老板给的路费 100", "客户给的定金 500",
    "奖学金 3000", "学校发的助学金 800", "公司发的过节费 500", "加班费 200", "出差补贴 260", "电费补贴 50", "发工资了 9000", "老婆工资 8000", "退休工资 3000",
  ])("%s 是收入", async (text) => {
    const { drafts, confirm } = await parse(text);
    expect(drafts.map((draft) => draft.type)).toEqual(["收入"]);
    expect(confirm).not.toContain(unclear);
  });

  it.each([
    "份子钱 500", "随礼 300", "领导结婚给礼金 800", "同事收份子钱 200", "房租 900", "房东收房租 900", "给公司交房租 900",
    "给爸妈生活费 900", "孩子零花钱 50", "打给女儿生活费 900", "给孩子 100", "给保姆发工资 5000", "付保姆工资 900", "员工工资 900", "工资给老婆 900", "工资拿去还信用卡 900", "奖金用来还花呗 500", "给爸妈过节费 500",
    "生活费买菜 50", "奖学金请客 200", "发工资买衣服 300", "补贴家用 500", "电动车补胎 20", "工资卡年费 10", "外卖 30", "转了 300",
    "妈妈给孩子交学费 900", "老师发的试卷 5", "老公给交的话费 50", "打的回家 20", "给师傅小费 20",
  ])("%s 是支出", async (text) => {
    const { drafts, confirm } = await parse(text);
    expect(drafts.map((draft) => draft.type)).toEqual(["支出"]);
    expect(confirm).not.toContain(unclear);
  });

  it.each(["生活费 500", "张伟给的份子钱 500", "张伟给的 500", "老板给员工发工资 900", "扣工资 200", "房东退房租 500"])(
    "%s 说不清，先问", async (text) => expect((await parse(text)).confirm).toContain(unclear));

  it("单位发的钱直接记成工资", async () =>
    expect(await parse("公司发的过节费 500")).toMatchObject({ drafts: [{ type: "收入", category: "工资" }], confirm: [] }));

  it("给别人发工资不算“工资”这一类，点一下选个分类", async () => {
    const outcome = await parse("给保姆发工资 900");
    expect(outcome.drafts).toMatchObject([{ type: "支出", category: null }]);
    expect(onlyNeedsCategory(outcome)).toBe(true);
    expect((await parse("给保姆发工资")).confirm).toContain("缺少金额");
  });

  it("说不清收支时按上次选的填好，但还是要确认", async () => {
    const memory = [{ keyword: "生活费", type: "收入" as const, category: "其他" as const, updatedAt: 1 }];
    const { drafts, confirm } = await parseText("生活费 500", TODAY, null, memory);
    expect(drafts).toMatchObject([{ type: "收入", category: "其他" }]);
    expect(confirm).toEqual([unclear]);
  });
});
