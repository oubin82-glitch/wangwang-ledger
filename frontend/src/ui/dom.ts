type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** 创建元素的小工具。文字一律作为文本节点插入，账单备注里即使有 HTML 也不会被执行。 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Props = {}, ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) element.addEventListener(key.slice(2), value as EventListener);
    else if (key === "class") element.className = String(value);
    else if (key === "value" || key === "checked" || key === "selected" || key === "disabled") {
      (element as unknown as Props)[key] = value;
    } else element.setAttribute(key, value === true ? "" : String(value));
  }
  element.append(...children.flat().filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return element;
}

export function money(cents: number): string {
  return (cents / 100).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function select(options: readonly string[], value: string, props: Props = {}): HTMLSelectElement {
  return h("select", props, options.map((o) => h("option", { value: o, selected: o === value }, o || "请选择")));
}

export function field(label: string, control: HTMLElement): HTMLLabelElement {
  return h("label", { class: "field" }, h("span", {}, label), control);
}

/** 一排按钮里选一个，比下拉框少点两下 */
export function choice<T extends string>(label: string, options: readonly T[], value: T | null, extra: {
  class?: string; show?: (option: T) => Child[]; pick?: (value: T) => void;
} = {}): { element: HTMLElement; value: () => T | null } {
  const buttons = options.map((option) => h("button", {
    type: "button", "aria-pressed": String(option === value),
    onclick: () => {
      value = option;
      buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(options[i] === option)));
      extra.pick?.(option);
    },
  }, extra.show?.(option) ?? option));
  return {
    element: h("div", { class: extra.class ?? "tabs", role: "group", "aria-label": label }, buttons),
    value: () => value,
  };
}

export interface ToastAction { label: string; run: () => void }

/** 手机键盘会盖住屏幕底部，提示要挪到键盘上面 */
function placeToast(): void {
  const box = document.querySelector<HTMLElement>(".toast");
  if (!box || !visualViewport) return;
  const covered = innerHeight - visualViewport.height - visualViewport.offsetTop;
  box.style.bottom = covered > 100 ? `${covered + 12}px` : "";
}
globalThis.visualViewport?.addEventListener("resize", placeToast); // 跑单元测试时没有这个对象

let hideToast = 0;
/** 底部提示，可带操作按钮（如 5 秒内撤销） */
export function toast(message: string, action?: ToastAction | ToastAction[], ms = action ? 5000 : 3500): void {
  document.querySelector(".toast")?.remove();
  clearTimeout(hideToast);
  const box = h("div", { class: "toast", role: "status" }, h("span", {}, message),
    [action ?? []].flat().map(({ label, run }) =>
      h("button", { type: "button", onclick: () => { box.remove(); run(); } }, label)));
  document.body.append(box);
  placeToast();
  hideToast = window.setTimeout(() => box.remove(), ms);
}

export function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
