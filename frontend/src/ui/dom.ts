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

let hideToast = 0;
/** 底部提示，可带一个操作按钮（如 5 秒内撤销） */
export function toast(message: string, action?: { label: string; run: () => void }, ms = action ? 5000 : 3500): void {
  document.querySelector(".toast")?.remove();
  clearTimeout(hideToast);
  const box = h("div", { class: "toast", role: "status" }, h("span", {}, message),
    action && h("button", { type: "button", onclick: () => { box.remove(); action.run(); } }, action.label));
  document.body.append(box);
  hideToast = window.setTimeout(() => box.remove(), ms);
}

export function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
