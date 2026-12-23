import { describe, expect, it } from "vitest";
import { parseText } from "../src/parser";
import { redPacketType } from "../src/parser/redpacket";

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
    for (const word of ["妈", "姐", "老板", "去奶奶家", "结婚"]) redPacketType(`${word.repeat(300)}和给的红包`);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
