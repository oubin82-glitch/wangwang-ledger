/**
 * 解析评测。在 frontend 目录运行：
 *   npm run eval                    只测本地规则，不需要 Key
 *   npm run eval -- --llm           加测大模型和混合方案，需要先启动后端并设置 ACCESS_CODE
 *   npm run eval -- --set dev       用调试集（调 Prompt 时用）
 *
 * 中断后重新运行会接着做：已有的模型结果保存在 results/cache.json。
 * 模型繁忙时先跳过这一句做下一句，最后再补。繁忙的重试也占用后端的每日次数。
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hasAnyNumber } from "../frontend/src/parser/amount";
import { parseByRules } from "../frontend/src/parser/rules";
import type { Draft } from "../frontend/src/types";

const TODAY = "2026-12-22"; // 固定“今天”，标准答案才不会变
const API = "http://127.0.0.1:8000/api/parse";
const INTERVAL_MS = 4000; // 每分钟约 15 次，低于后端每分钟 20 次的上限
const BUSY_WAITS_S = [10, 20, 60, 120, 300, 600]; // 连续繁忙就越等越久
const MAX_BUSY = 14; // 连续繁忙这么多次就停下，约等 1 个半小时
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE_FILE = path.join(HERE, "results", "cache.json");

type Expected = [amount: number | null, type: string, category: string, date: string];
interface Case { text: string; tags: string[]; items: Expected[] }
interface Answer { items: Expected[]; ms: number; calledModel: boolean; error?: string }
interface Cached { items: Expected[]; ms: number; model: string; error?: string }

const args = process.argv.slice(2);
const setName = args.includes("dev") ? "dev" : "test";
const useModel = args.includes("--llm");
const cases: Case[] = fs.readFileSync(path.join(HERE, `${setName}.jsonl`), "utf8")
  .split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line));

const fromDrafts = (drafts: Draft[]): Expected[] =>
  drafts.map((d) => [d.amountCents === null ? null : d.amountCents / 100, d.type, d.category ?? "", d.date]);

function runRules(c: Case): Answer & { confident: boolean } {
  const start = performance.now();
  const result = parseByRules(c.text, TODAY);
  // 没有数字的句子不会去问模型，和线上流程保持一致
  const confident = result.confident || !hasAnyNumber(c.text);
  return { items: fromDrafts(result.drafts), ms: performance.now() - start, calledModel: false, confident };
}

const cache: Record<string, Cached> = fs.existsSync(CACHE_FILE) ? JSON.parse(fs.readFileSync(CACHE_FILE, "utf8")) : {};
const promptHash = (version: string) => createHash("sha256")
  .update(fs.readFileSync(path.join(HERE, "..", "backend", "prompts", `parse_${version}.md`))).digest("hex").slice(0, 8);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const keyOf = (c: Case, version: "v1" | "v2") => `${version}:${promptHash(version)}:${c.text}`; // Prompt 改了，旧结果自动失效

/** 问一次模型并存下结果；模型繁忙时返回 false */
async function askOnce(c: Case, version: "v1" | "v2"): Promise<boolean> {
  await wait(INTERVAL_MS);
  const start = performance.now();
  const response = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Access-Code": encodeURIComponent(process.env.ACCESS_CODE ?? "") },
    // 关掉备用模型，避免两个模型的结果混在一起
    body: JSON.stringify({ text: c.text, today: TODAY, timezone: "Asia/Shanghai", prompt_version: version, allow_fallback: false }),
  }).catch(() => { throw new Error("连不上后端，请先启动后端"); });
  const data: any = await response.json();
  const ms = performance.now() - start; // 只算成功的这一次，不含繁忙时的等待
  if (response.status === 503 && data.detail?.includes("繁忙")) return false;
  // 格式两次都不对，算答错，也存下来：重新运行时不给它多一次机会
  if (response.status === 502 && data.detail?.includes("格式")) cache[keyOf(c, version)] = { items: [], ms, model: "", error: data.detail };
  else if (!response.ok) throw new Error(data.detail);
  else cache[keyOf(c, version)] = { items: data.items.map((i: any) => [i.amount, i.type, i.category, i.date]), ms, model: data.model };
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 1));
  return true;
}

async function runModel(version: "v1" | "v2"): Promise<Answer[]> {
  const todo = cases.filter((c) => !cache[keyOf(c, version)]);
  let busy = 0;
  while (todo.length) {
    const c = todo.shift()!;
    if (await askOnce(c, version)) busy = 0;
    else {
      todo.push(c); // 排到最后再试
      busy += 1;
      if (busy === MAX_BUSY) throw new Error("模型一直繁忙");
      const seconds = BUSY_WAITS_S[Math.min(busy, BUSY_WAITS_S.length) - 1];
      console.log(`\n大模型繁忙，先跳过这句，${seconds} 秒后继续`);
      await wait(seconds * 1000);
    }
    process.stdout.write(`\rPrompt ${version}：${cases.length - todo.length}/${cases.length}`);
  }
  console.log();
  return cases.map((c) => {
    const { items, ms, error } = cache[keyOf(c, version)];
    return { items, ms, error, calledModel: true };
  });
}

interface Score {
  name: string; amount: number; category: number; date: number; exact: number;
  ms: number; modelRate: number; byTag: Record<string, [right: number, total: number]>; errors: string[];
}

function score(name: string, answers: Answer[]): Score {
  let total = 0;
  const right = { amount: 0, category: 0, date: 0, exact: 0 };
  const byTag: Score["byTag"] = {};
  const errors: string[] = [];
  cases.forEach((c, i) => {
    const got = answers[i].items;
    c.items.forEach((want, k) => {
      total += 1;
      if (got[k]?.[0] === want[0]) right.amount += 1;
      if (got[k]?.[2] === want[2]) right.category += 1;
      if (got[k]?.[3] === want[3]) right.date += 1;
    });
    // 整条全对：笔数、金额、收支、分类、日期全部一致；多出来的笔也算错
    const exact = JSON.stringify(got) === JSON.stringify(c.items);
    if (exact) right.exact += 1;
    else errors.push(`| ${c.text} | ${show(c.items)} | ${answers[i].error ?? show(got)} |`);
    for (const tag of c.tags) {
      byTag[tag] ??= [0, 0];
      byTag[tag][1] += 1;
      if (exact) byTag[tag][0] += 1;
    }
  });
  return {
    name, amount: right.amount / total, category: right.category / total, date: right.date / total,
    exact: right.exact / cases.length, ms: answers.reduce((sum, a) => sum + a.ms, 0) / answers.length,
    modelRate: answers.filter((a) => a.calledModel).length / answers.length, byTag, errors,
  };
}

const show = (items: Expected[]) =>
  items.length ? items.map(([a, t, c, d]) => `${a ?? "缺金额"} ${t} ${c || "未识别"} ${d.slice(5)}`).join("；") : "（无账单）";
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const time = (ms: number) => (ms < 1 ? "<1 ms" : `${Math.round(ms)} ms`);

const rules = cases.map(runRules);
const scores: Score[] = [score("纯规则", rules)];
let modelName = "";
if (useModel) {
  for (const version of ["v1", "v2"] as const) {
    const answers = await runModel(version).catch((error: Error) => {
      console.error(`\n没有跑完：${error.message}。已完成的都保存了，稍后重新运行会接着做`);
      process.exit(1);
    });
    scores.push(score(`纯大模型（Prompt ${version}）`, answers));
    if (version === "v2") {
      // 混合方案复用同一批模型结果：规则有把握用规则，否则用模型，耗时相加
      scores.push(score("混合（规则 + Prompt v2）", rules.map((r, i) =>
        r.confident ? r : { ...answers[i], ms: r.ms + answers[i].ms })));
    }
  }
  modelName = [...new Set(Object.values(cache).map((c) => c.model).filter(Boolean))].join("、");
}

const confident = rules.map((r, i) => ({ r, c: cases[i] })).filter(({ r }) => r.confident);
const confidentRight = confident.filter(({ r, c }) => JSON.stringify(r.items) === JSON.stringify(c.items)).length;
const pending = ["纯大模型（Prompt v1）", "纯大模型（Prompt v2）", "混合（规则 + Prompt v2）"]
  .map((name) => `| ${name} | 待测 | 待测 | 待测 | 待测 | 待测 | 待测 |`);
const tags = [...new Set(cases.flatMap((c) => c.tags))];

const report = [
  `# 评测结果：${setName === "test" ? "测试集" : "调试集"}（${cases.length} 条）`, "",
  `运行时间：${new Date().toLocaleString("zh-CN")}${modelName ? `；模型：${modelName}` : "；大模型部分还没有运行"}`, "",
  "| 方案 | 金额 | 分类 | 日期 | 整条全对 | 平均耗时 | 调用模型 |", "|---|---|---|---|---|---|---|",
  ...scores.map((s) => `| ${s.name} | ${pct(s.amount)} | ${pct(s.category)} | ${pct(s.date)} | ${pct(s.exact)} | ${time(s.ms)} | ${pct(s.modelRate)} |`),
  ...(useModel ? [] : pending), "",
  `规则认为自己有把握的有 ${confident.length} 条，其中全对 ${confidentRight} 条；其余 ${cases.length - confident.length} 条会交给大模型。`, "",
  "## 各类句子的整条全对率", "",
  `| 类型 | ${scores.map((s) => s.name).join(" | ")} |`, `|---|${scores.map(() => "---").join("|")}|`,
  ...tags.map((tag) => `| ${tag} | ${scores.map((s) => `${s.byTag[tag][0]}/${s.byTag[tag][1]}`).join(" | ")} |`),
  ...scores.flatMap((s) => ["", `## 错误样例：${s.name}（${s.errors.length} 条）`, "", "| 输入 | 标准答案 | 实际结果 |", "|---|---|---|", ...s.errors]), "",
].join("\n");

fs.writeFileSync(path.join(HERE, "results", `${setName}.md`), report);
console.log(report);
