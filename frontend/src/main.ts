import { Ledger, type Mode } from "./db/store";
import { demoEntries, demoPlan } from "./demo/data";
import { carryOver, isOwn, type CarryResult } from "./demo/own";
import type { Budget, FixedBill } from "./plan";
import "./style.css";
import { today, type App } from "./ui/app";
import { disposeCharts, renderDashboard } from "./ui/dashboard";
import { h, toast } from "./ui/dom";
import { renderHome } from "./ui/home";
import { lineIcon } from "./ui/icons";
import { renderImport } from "./ui/import";
import { clearFilters, renderList } from "./ui/list";
import { renderSettings } from "./ui/settings";
import { startUpdates } from "./ui/update";

const PAGES = {
  home: { label: "记账", render: renderHome },
  list: { label: "账单", render: renderList },
  stats: { label: "看板", render: renderDashboard },
  import: { label: "导入", render: renderImport },
  settings: { label: "设置", render: renderSettings },
} as const;
type PageId = keyof typeof PAGES;

const MODE_KEY = "wangwang-mode";
const root = document.querySelector<HTMLElement>("#app")!;

function currentPage(): PageId {
  const id = location.hash.slice(1);
  return id in PAGES ? (id as PageId) : "home";
}

function savedMode(): Mode {
  try { return localStorage.getItem(MODE_KEY) === "mine" ? "mine" : "demo"; } catch { return "demo"; }
}

/** 演示数据的内容变了就把末尾的数字加 1，老访客也能看到新内容 */
const seedOf = (date: string) => `${date}#3`;

async function openLedger(mode: Mode): Promise<Ledger> {
  const ledger = await Ledger.open(mode);
  // 演示数据每天重新生成，保证“本月”总有内容
  if (mode === "demo" && (await ledger.getMeta("seededOn")) !== seedOf(today())) {
    // 有人会在这里记真账，重置时只清示例，自己记的留着
    const entries = await ledger.all();
    await ledger.remove(entries.filter((e) => !isOwn(e)).map((e) => e.id));
    await ledger.put(demoEntries(today(), Date.now()));
    if (!entries.some(isOwn)) await ledger.setRules([]);
    const { budget, fixed, noSpend } = demoPlan(today());
    await ledger.setMeta("budget", budget);
    await ledger.setMeta("fixedBills", fixed);
    await ledger.setMeta("noSpend", noSpend);
    await ledger.setMeta("seededOn", seedOf(today()));
  }
  return ledger;
}

async function loadData(ledger: Ledger): Promise<Pick<App, "entries" | "rules" | "budget" | "fixed" | "noSpend">> {
  return {
    entries: await ledger.all(),
    rules: await ledger.getRules(),
    budget: (await ledger.getMeta<Budget | null>("budget")) ?? null,
    fixed: (await ledger.getMeta<FixedBill[]>("fixedBills")) ?? [],
    noSpend: (await ledger.getMeta<string[]>("noSpend")) ?? [],
  };
}

let renderId = 0;
async function render(app: App): Promise<void> {
  const id = ++renderId;
  const page = currentPage();
  const content = await PAGES[page].render(app);
  if (id !== renderId) return; // 期间又切换了页面，丢弃旧结果
  if (page !== "stats") disposeCharts();
  const demo = app.ledger.mode === "demo";
  root.dataset.page = page;
  root.replaceChildren(
    h("header", {}, h("a", { class: "brand", href: "#home" }, h("span", { class: "seal" }, lineIcon("seal")), "旺旺记账本"),
      h("nav", { "aria-label": "主导航" }, (Object.keys(PAGES) as PageId[]).map((key) =>
        h("a", { href: `#${key}`, "aria-current": key === page ? "page" : undefined }, lineIcon(key), PAGES[key].label)))),
    h("div", { class: "banner offline", hidden: navigator.onLine }, "当前没有网络，仍可记账和查看账单，大模型暂时不能用。"),
    ...(demo ? [h("div", { class: "banner" }, h("strong", {}, "演示模式"), " 数据均为虚构。",
      h("button", { type: "button", class: "link", onclick: () => app.switchMode("mine") }, "开始记我自己的账"))] : []),
    h("main", {}, content));
}

async function start(): Promise<void> {
  const ledger = await openLedger(savedMode());
  const app: App = {
    ledger,
    ...(await loadData(ledger)),
    async reload() {
      Object.assign(app, await loadData(app.ledger));
      await render(app);
    },
    async switchMode(mode) {
      const next = await openLedger(mode);
      let carried: CarryResult | null = null;
      let failed = false;
      if (mode === "mine" && app.ledger.mode === "demo") {
        try { carried = await carryOver(app.ledger, next); } catch { failed = true; }
      }
      app.ledger.close();
      app.ledger = next;
      localStorage.setItem(MODE_KEY, mode);
      await app.reload();
      scrollTo(0, 0);
      if (failed) toast("演示账本里自己记的账没有带过来，还留在演示账本里", undefined, 8000);
      else if (carried && (carried.moved || carried.same)) {
        const { moved, same, undo } = carried;
        const text = [moved && `已把你自己记的 ${moved} 笔带过来，示例没有带`, same && `有 ${same} 笔这里已经有一样的，没有重复带`].filter(Boolean).join("；");
        toast(text, moved ? { label: "撤销", run: async () => { await undo(); await app.reload(); } } : undefined, 10000);
      }
      return carried?.moved ?? 0;
    },
  };
  addEventListener("hashchange", () => {
    // 手机上按返回键时，弹窗要跟着关掉，不能留在新页面上
    document.querySelectorAll("dialog").forEach((dialog) => dialog.close());
    if (currentPage() !== "list") clearFilters(); // 免得下次进账单页，以为少了账
    void render(app).then(() => scrollTo(0, 0));
  });
  // 手机上常常是第二天切回来，页面还停在昨天：日期变了就刷新
  let shownOn = today();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || shownOn === today() || document.querySelector("dialog[open]")) return;
    shownOn = today();
    void app.reload();
  });
  const showNetwork = () => { document.querySelector<HTMLElement>(".offline")!.hidden = navigator.onLine; };
  addEventListener("online", showNetwork);
  addEventListener("offline", showNetwork);
  await render(app);
  // 电脑上打开就能直接打字；手机上不自动弹出键盘
  if (currentPage() === "home" && matchMedia("(pointer: fine)").matches) {
    document.querySelector<HTMLTextAreaElement>("#quick-input")?.focus();
  }
}

startUpdates();
start().catch(() => {
  root.replaceChildren(h("p", { class: "empty" }, "账本打不开。请检查浏览器是否处于无痕模式，或禁用了本地存储。"));
});
