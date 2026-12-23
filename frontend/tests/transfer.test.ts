import { describe, expect, it, vi } from "vitest";
import { parseBackup, toBackupJson } from "../src/db/backup";
import { applyMemory, learn, similarEntries } from "../src/memory";
import { parseText } from "../src/parser";
import { isMove } from "../src/parser/transfer";
import { parseQueryByRules } from "../src/query/parse";
import { runQuery } from "../src/query/run";
import { totals } from "../src/stats/summary";
import { savedText } from "../src/ui/saved";
import { entry } from "./helpers";

const TODAY = "2026-12-23";
const parse = (text: string) => parseText(text, TODAY, null);

describe("钱只是换个地方放：照样记，不计入收支", () => {
  it.each([
    "存钱 500", "存了 500", "昨天去银行存了 800", "存定期 1000", "定存 900", "往余额宝里放了 200", "存了 300 到余额宝", "工资存了 900", "攒钱买车 900", "给孩子存钱 500", "把剩的 300 存了", "存零钱罐里 20",
    "取钱 500", "取现 300", "ATM 取了 500", "从余额宝取了 300", "取了 500 现金", "提现 200", "微信提现到银行卡 500", "提了 500 现金",
    "转到余额宝 500", "余额宝转出 200", "从招行转到工行 800", "转给自己 300", "支付宝的钱转到银行卡 500", "转账到银行卡 500",
    "买理财 900", "买了点基金 200", "基金定投 500", "股票加仓 500", "基金赎回 800", "理财到期 1000", "定期到期 900", "卖股票 800", "把基金卖了 300", "清仓股票 900", "余额宝 300",
    "还信用卡 900", "信用卡还款 900", "还了花呗 300", "还招商银行信用卡 800", "信用卡 900", "美团月付还款 60", "还上个月的花呗 600", "工资拿去还信用卡 900", "帮自己还信用卡 500", "京东白条 88",
  ])("%s", async (text) => {
    const { drafts, confirm } = await parse(text);
    expect(drafts).toMatchObject([{ counted: false, category: "其他" }]);
    expect(confirm).toEqual([]); // 说清楚了，不用再问
  });

  it.each([
    "理发店存了 500", "存了 500 到会员卡", "饭卡存了 100", "存话费 100", "存包 10", "存钱罐 25", "寄存行李 20", "存储卡 89", "给我妈存了 500", "存了 500 理发", "存钱进游戏 100",
    "取快递 3", "取钱包 30", "取钱买菜 50", "取钱给我妈 500", "取款手续费 4", "提现扣了 1", "自取奶茶 15",
    "转给我妈 500", "转到老婆支付宝 800", "转微信 200", "转账给朋友 100", "充卡 100", "充值卡 50", "从余额宝付的饭钱 25",
    "理财课 99", "股票书 40", "基金亏了 100", "炒股赔了 300", "基金会捐款 100", "班级基金 30", "定期买药 100", "补仓鼠粮 20", "卖股票手续费 5", "清仓衣服 90",
    "信用卡年费 200", "花呗利息 5", "用花呗买鞋 300", "刷信用卡 500", "付款 信用卡 500", "帮我妈还信用卡 500", "还老婆的信用卡 900", "给弟弟还花呗 300", "白条鸡 30",
    "还房贷 900", "车贷 700", "还朋友 300", "还利息 50",
  ])("%s 是真花掉的，仍算支出", async (text) => {
    const { drafts } = await parse(text);
    expect(drafts).toMatchObject([{ type: "支出" }]);
    expect(drafts[0].counted).toBeUndefined();
  });

  it.each([
    "余额宝收益 3", "理财赚了 45", "卖股票赚了 300", "定期利息 100", "股票分红 45", "拼多多提现 5", "奖金 600 存起来", "工资转到卡里 900",
    "老板转到我卡里 800", "我妈转到我微信 500", "公司打到卡上 800", "老公给我卡里转了 500", "妈妈给我打卡里 500", "公司打卡上了 900", "上次垫的钱室友转我了 60", "退款退回花呗 50",
  ])("%s 是进账，仍算收入", async (text) => {
    const { drafts } = await parse(text);
    expect(drafts).toMatchObject([{ type: "收入" }]);
    expect(drafts[0].counted).toBeUndefined();
  });

  it.each(["红包存余额宝 200", "张伟转到我卡里 500", "公众号提现 90"])("%s 说不清，先问", async (text) =>
    expect((await parse(text)).confirm).toContain("分不清收入还是支出"));

  it("和别的账一起说时各算各的，看明白的“还款”不再多问", async () => {
    const { drafts, confirm } = await parse("信用卡还款 900，午饭 20");
    expect(drafts.map((d) => [d.note, d.counted])).toEqual([["信用卡还款", false], ["午饭", undefined]]);
    expect(confirm).toEqual([]);
    expect((await parse("还了信用卡 900，朋友还了我 300")).confirm).toContain("涉及退款、借还、转账或报销");
  });
  it("金额大的仍要确认，卡片里也是不计入", async () => {
    expect(await parse("存了 2 万")).toMatchObject({ drafts: [{ amountCents: 2_000_000, note: "存钱", counted: false }], confirm: ["金额超过 1000 元"] });
  });
  it.each([["存了 500", "存钱"], ["取了 500 现金", "取现金"], ["取了 300 块钱", "取钱"], ["存了 300 到余额宝", "存了 到余额宝"]])("%s，备注写成“%s”", async (text, note) =>
    expect((await parse(text)).drafts[0].note).toBe(note));
  it("大模型返回的结果也补上", async () => {
    const drafts = [{ amountCents: 90000, type: "支出" as const, category: "其他" as const, date: TODAY, note: "还信用卡" }];
    const fallback = vi.fn().mockResolvedValue({ drafts, parser: "模型" });
    expect((await parseText("那个卡的账我给结了花掉 900 块", TODAY, fallback)).drafts[0].counted).toBe(false);
  });
});

describe("选过要计入的，以后都计入", () => {
  const { rules } = learn([], "还信用卡", "支出", "购物", 1, true)!;
  it("记住，并沿用到同样的说法", async () => {
    expect(rules).toEqual([{ keyword: "还信用卡", type: "支出", category: "购物", updatedAt: 1, counted: true }]);
    const { drafts, confirm } = await parseText("还信用卡 900", TODAY, null, rules);
    expect(drafts).toMatchObject([{ category: "购物", counted: true }]);
    expect(confirm).toEqual([]);
  });
  it("后来只改分类，不影响是否计入；改回不计入就恢复默认", () => {
    expect(learn(rules, "还信用卡", "支出", "其他", 2)!.rules[0].counted).toBe(true);
    expect(learn(rules, "还信用卡", "支出", "其他", 2, false)!.rules[0].counted).toBeUndefined();
  });
  it("只记过分类的，仍然不计入", () => {
    const only = learn([], "还信用卡", "支出", "购物", 1)!.rules;
    const draft = { amountCents: 100, type: "支出" as const, category: "其他" as const, date: TODAY, note: "还信用卡", counted: false };
    expect(applyMemory([draft], only, "还信用卡 1")).toEqual([{ ...draft, category: "购物" }]);
  });
  it("随备份保存", () => {
    expect(parseBackup(toBackupJson([], rules, 1)).rules).toEqual(rules);
    expect(() => parseBackup(toBackupJson([], [{ ...rules[0], counted: "是" as never }], 1))).toThrow();
  });
  it("找出以前算进收支的同类账", () => {
    const before = entry({ note: "还信用卡" });
    const old = entry({ note: "还信用卡", category: "购物" });
    const done = entry({ note: "还信用卡", counted: false });
    expect(similarEntries([before, old, done], { ...before, counted: false }, before, "还信用卡")).toEqual([old]);
  });
});

describe("固定支出和手动记账只看备注", () => {
  it.each([["还花呗", true], ["基金定投", true], ["存钱", true], ["房租", false], ["视频会员", false], ["信用卡年费", false], ["", false]])("%s → %s", (note, want) =>
    expect(isMove(note)).toBe(want));
});

describe("记完的提示", () => {
  const off = { counted: false, category: "其他" as const, date: TODAY };
  it("写清楚不计入收支", () => {
    expect(savedText([entry({ ...off, note: "还信用卡", amountCents: 90000 })], TODAY)).toBe("已记：还信用卡 900.00 元，不计入收支");
    expect(savedText([entry({ ...off, note: "基金赎回", amountCents: 80000, type: "收入" })], TODAY)).toBe("已记：基金赎回 800.00 元，不计入收支");
  });
  it("好几笔时说明有几笔不计入", () => {
    const lunch = entry({ note: "午饭", amountCents: 2000, date: TODAY });
    const move = entry({ ...off, note: "存钱", amountCents: 50000 });
    expect(savedText([lunch, move], TODAY)).toBe("已记 2 笔，支出 20.00 元，其中 1 笔不计入收支");
    expect(savedText([move, { ...move, id: "x" }], TODAY)).toBe("已记 2 笔，都不计入收支");
  });
});

describe("问存钱、还信用卡花了多少", () => {
  const off = { counted: false, category: "其他" as const };
  const all = [
    entry({ note: "午饭", amountCents: 3000 }), entry({ note: "信用卡年费", amountCents: 20000, category: "其他" }),
    entry({ ...off, note: "还信用卡", amountCents: 90000 }), entry({ ...off, note: "信用卡还款", amountCents: 10000 }),
    entry({ ...off, note: "取现", amountCents: 40000 }), entry({ ...off, note: "买基金", amountCents: 100000 }),
    entry({ ...off, note: "基金赎回", amountCents: 70000, type: "收入" }),
  ];
  const ask = (text: string, entries = all) => {
    const { query, confident } = parseQueryByRules(text, TODAY, entries);
    return { query, confident, answer: runQuery(query, entries, TODAY) };
  };
  it.each([
    ["这个月还信用卡多少", 100000], ["这个月信用卡还了多少", 100000], ["这个月还了几次信用卡", 100000], ["这个月取了多少钱", 40000],
    ["今年买了多少基金", 100000], ["这个月买基金花了多少", 100000], ["基金赎回多少", 70000],
  ])("%s", (text, cents) => {
    const { confident, answer } = ask(text);
    expect(confident).toBe(true);
    expect(answer.totalCents).toBe(cents);
    expect(answer.conditions).toContain("收支：不计入");
  });
  it("问总支出时不算进去，但说明另有几笔", () => {
    const { answer } = ask("这个月花了多少");
    expect(answer.totalCents).toBe(23000);
    expect(answer.aside).toHaveLength(5);
  });
  it("没记过存钱时，“存了多少”问的是结余", () => {
    expect(ask("这个月存了多少钱").query.metric).toBe("结余");
    const saved = [...all, entry({ ...off, note: "存银行", amountCents: 50000 })];
    expect(ask("这个月存了多少钱", saved)).toMatchObject({ query: { metric: "合计" }, answer: { totalCents: 50000 } });
  });
  it("看板合计不受影响", () => expect(totals(all)).toEqual({ income: 0, expense: 23000, balance: -23000 }));
});
