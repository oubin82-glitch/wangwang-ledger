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
    for (const word of ["妈", "姐", "老板", "去奶奶家", "结婚", "还", "退", "收", "出", "给我"]) {
      detectType(`${word.repeat(300)}和给的红包`, ["人情"]);
      detectType(word.repeat(300), []);
    }
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("别的钱也一样：先看谁给谁，没说的再看是什么钱", () => {
  const unclear = "分不清收入还是支出";

  it.each([
    "收礼金 5000", "朋友给的份子钱 500", "亲戚随的份子 300", "我结婚同事给的礼金 600", "收房租 2000", "房客给的房租 2000", "楼上租客交房租 900", "商铺收租 900",
    "爸妈给的生活费 2000", "家里打来生活费 1500", "老公给的零花钱 300", "老公给的 1000", "妈妈转了 500", "老板给了我 100", "老板给的路费 100", "客户给的定金 500",
    "奖学金 3000", "学校发的助学金 800", "公司发的过节费 500", "加班费 200", "房东退房租 500", "室友还我房租 900", "出差补贴 260", "电费补贴 50", "发工资了 9000", "老婆工资 8000", "退休工资 3000",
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

  it.each(["生活费 500", "张伟给的份子钱 500", "张伟给的 500", "老板给员工发工资 900", "扣工资 200"])(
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

describe("卖东西、还钱退钱和其他进账", () => {
  const unclear = "分不清收入还是支出";

  it.each([
    "旧书包卖了 20", "旧沙发卖给邻居 90", "闲鱼出了个耳机 80", "把相机出了 900", "羽绒服出给同学 150", "卖鸡蛋的钱 35", "转让健身卡 500",
    "室友还水费 30", "大学同学还钱 500", "欠我的钱还了 300", "把钱还我了 50", "退押金 100", "退税 600", "退了双鞋 199", "驾校退学费 800", "房东把押金退给我 900",
    "保险赔了 900", "碎屏险赔了 300", "快递赔了我 30", "公司报销了餐费 120", "打车费报了 30",
    "客户打款 900", "客户付我 500", "我妈给我的 200", "爸妈转来 900", "室友转我了 60", "室友转来水电费 80", "老公给我买菜钱 200", "奶奶塞钱 200", "收到打车费 30",
    "买彩票中了 50", "打麻将赢了 80", "比赛获奖 300", "炒股赚了 120", "养老金 900", "生活补助 300", "外快 300", "分红 66", "定期利息 120",
    "我把相机卖了 900", "群里抢到 2.5", "收款 35", "收尾款 900", "房子出租 900", "拼多多提现 5", "跑滴滴 200", "送外卖挣了 180", "给人修电脑收了 50",
  ])("%s 是收入", async (text) => {
    const { drafts, confirm } = await parse(text);
    expect(drafts.map((draft) => draft.type)).toEqual(["收入"]);
    expect(confirm).not.toContain(unclear);
  });

  it.each([
    "小卖部买水 3", "专卖店皮鞋 400", "卖菜阿姨那买青菜 8", "楼下卖煎饼的 8", "自动售货机 5", "出租车 22", "出去吃饭 60", "转让费 900",
    "还信用卡 900", "还了表哥 500", "还我妈钱 300", "把欠的钱还了 200", "还买了水 3", "还书超期 2", "共享充电宝还充电 4",
    "退烧药 25", "退休同事欢送会 100", "退货运费 10", "高铁退票扣了 40", "退不掉的门票 80", "押金不退 200", "进退两难打车 30",
    "赔给邻居 200", "赔了对方 300", "赔礼道歉买水果 80", "这顿能报销 80", "报销单打印 1", "基金赔了 200",
    "交养老金 900", "付中介佣金 900", "奖励自己一顿火锅 120", "工资到手先吃顿好的 100", "贷款利息 200", "逾期利息 30", "提现手续费 1",
    "收银台买口香糖 5", "收割机租金 500", "收快递 5", "看中了一件大衣 500", "中了暑买药 20", "获奖证书 5", "领带 80", "跑滴滴加油 200", "抢到演唱会门票 800", "旧沙发 300",
    "吃饭我出了 50", "我出了一部分 50", "衣服我出了 80", "把饭钱出了 60", "学长卖给我的自行车 100", "耳机同学卖给我 80", "裙子老公买给我 300", "闲鱼出价买了相机 800", "机票退改费 100",
    "给我妈医药费 300", "给我的车加油费 200", "老公给我交话费 50", "老公打的车费 30", "高铁票抢到了 300", "签证拿到了 900", "收到快递 10", "收到快递付了运费 10", "孩子还缴了餐费 200",
  ])("%s 是支出", async (text) => {
    const { drafts, confirm } = await parse(text);
    expect(drafts.map((draft) => draft.type)).toEqual(["支出"]);
    expect(confirm).not.toContain(unclear);
  });

  it.each([
    "卖菜 50", "相机出了 700", "票转出去了 180", "张伟还了 200", "帮同事还钱 100", "打碎杯子赔了 30", "群收款 25", "提现 200", "代课 50",
    "老师收钱 50", "停车场收了 10", "聚餐收款 80", "赢了比赛请客 100", "赚钱真难买个蛋糕 30", "赢了钱花掉 100",
  ])("%s 说不清，先问", async (text) => expect((await parse(text)).confirm).toContain(unclear));

  it.each([["旧书卖了 30", "其他"], ["闲鱼出了个耳机 80", "其他"], ["送外卖挣了 180", "工资"], ["跑滴滴 200", "工资"], ["打麻将赢了 80", "娱乐"]])(
    "%s 的分类是%s，不跟着东西走", async (text, category) =>
      expect(await parse(text)).toMatchObject({ drafts: [{ type: "收入", category }], confirm: [] }));

  it("猜成支出、用户改成过收入的，下次照样说就填收入，仍要确认", async () => {
    const memory = [{ keyword: "街拍", type: "收入" as const, category: "其他" as const, updatedAt: 1 }];
    const before = await parse("街拍 300");
    expect(before.drafts).toMatchObject([{ type: "支出", category: null }]);
    expect(onlyNeedsCategory(before)).toBe(true);

    const after = await parseText("街拍 260", TODAY, null, memory);
    expect(after.drafts).toMatchObject([{ type: "收入", category: "其他" }]);
    expect(after.confirm).toEqual([unclear]);

    // 只是提到同样的词，不能跟着改
    expect((await parseText("街拍道具 50", TODAY, null, memory)).drafts).toMatchObject([{ type: "支出", category: null }]);
  });
});
