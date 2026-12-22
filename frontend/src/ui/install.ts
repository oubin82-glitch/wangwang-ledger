import { h } from "./dom";

const DISMISS_KEY = "wangwang-install-tip";

/** 苹果手机上，没有添加到主屏幕的网页，约一周没用就可能被系统清空本地数据 */
export function mayBeCleared(nav: { userAgent: string; platform: string; maxTouchPoints: number; standalone?: boolean }): boolean {
  const apple = /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1); // 新 iPad 自称 Mac
  return apple && !nav.standalone;
}

export function keepSafeNotice(hasEntries: boolean): HTMLElement | null {
  if (!mayBeCleared(navigator) || localStorage.getItem(DISMISS_KEY)) return null;
  const box = h("div", { class: "notice" },
    h("strong", {}, "请先添加到主屏幕再记账。"),
    "在浏览器里约一周没用，系统可能会清空账单。点分享按钮，选“添加到主屏幕”，以后从桌面图标打开。",
    // 桌面版的数据是另存的，直接换过去会以为账单丢了
    hasEntries && "桌面版一开始是空的，请先在“设置”里导出备份，再到桌面版里恢复。",
    h("button", { type: "button", class: "link", onclick: () => { localStorage.setItem(DISMISS_KEY, "1"); box.remove(); } }, "知道了"));
  return box;
}
