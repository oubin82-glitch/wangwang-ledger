/** 新版本的检查和切换。换新版要刷新页面，所以等用户手上没事时再刷 */
import { registerSW } from "virtual:pwa-register";
import { h, toast } from "./dom";

declare const __BUILD_TIME__: string;

const UPDATED_KEY = "wangwang-updated";
const CHECK_EVERY = 10 * 60000;
let registration: ServiceWorkerRegistration | undefined;
let lastCheck = Date.now();
let waiting = 0;

/** 正在填东西、有撤销提示、正在听语音或正在导入时，刷新会打断用户 */
function inUse(): boolean {
  const active = document.activeElement;
  return Boolean(
    document.querySelector("dialog[open], .toast, .mic.on") ||
    document.querySelector<HTMLTextAreaElement>("#quick-input")?.value ||
    location.hash === "#import" ||
    (active?.matches("input, select, textarea") && active.id !== "quick-input"));
}

function switchWhenIdle(): void {
  if (waiting) return;
  const attempt = () => {
    if (inUse()) return;
    clearInterval(waiting);
    sessionStorage.setItem(UPDATED_KEY, "1");
    location.reload();
  };
  waiting = window.setInterval(attempt, 2000);
  attempt();
}

export function startUpdates(): void {
  if (sessionStorage.getItem(UPDATED_KEY)) {
    sessionStorage.removeItem(UPDATED_KEY);
    toast("已更新到最新版");
  }
  // 第一次安装也会触发 controllerchange，那时页面本来就是新的
  let controlled = Boolean(navigator.serviceWorker?.controller);
  navigator.serviceWorker?.addEventListener("controllerchange", () => {
    if (controlled) switchWhenIdle();
    controlled = true;
  });
  registerSW({ immediate: true, onNeedReload: switchWhenIdle, onRegisteredSW: (_url, r) => { registration = r; } });
  // 手机上常常不关、只是切回来，这时也查一次
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || !navigator.onLine || Date.now() - lastCheck < CHECK_EVERY) return;
    lastCheck = Date.now();
    registration?.update().catch(() => {}); // 查不到就等下次
  });
}

export function versionCard(): HTMLElement {
  const state = h("p", { class: "hint", role: "status" });
  const check = h("button", { type: "button", onclick: async () => {
    check.disabled = true;
    state.textContent = "正在检查…";
    try {
      if (!navigator.onLine) throw new Error("offline");
      registration ??= await navigator.serviceWorker?.getRegistration();
      if (!registration) { state.textContent = "离线组件还没装好。请联网停留一分钟，再打开一次"; return; }
      await registration.update();
      const next = registration.installing ?? registration.waiting;
      if (!next) { state.textContent = waiting ? "新版已下载好，马上刷新" : "已经是最新版"; return; }
      state.textContent = "发现新版，正在下载。请先别关，下载完会自动刷新";
      next.addEventListener("statechange", () => {
        if (next.state === "redundant") state.textContent = "新版没有下载完，请换个网络再试";
      });
    } catch {
      state.textContent = "检查失败，请确认网络后再试。账单不受影响";
    } finally {
      check.disabled = false;
    }
  } }, "检查更新");
  return h("div", { class: "card" }, h("h2", {}, "版本"), h("p", {}, `当前版本：${__BUILD_TIME__}`),
    h("p", { class: "hint" }, "联网打开时会自动更新，更新不会动你的账单。"),
    h("div", { class: "actions" }, check), state);
}
