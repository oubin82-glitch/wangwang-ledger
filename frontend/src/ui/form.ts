import { matchCategories } from "../parser/category";
import { addDays, dayName, isValidDate } from "../parser/date";
import { isMove } from "../parser/transfer";
import { CATEGORIES, type Draft, type TxType } from "../types";
import { today } from "./app";
import { choice, field, h, money } from "./dom";
import { categoryIcon } from "./icons";

interface FormOptions {
  title: string;
  drafts: Draft[];
  /** 需要确认的原因 */
  reasons?: string[];
  message?: string;
  /** 只差分类：点一下图标就保存 */
  quick?: boolean;
  /** 让用户自己选要不要计入收支。存钱、还信用卡这类不用说也会显示 */
  counted?: boolean;
  /** 编辑已有账单时显示删除按钮 */
  onDelete?: () => void;
}

export function parseAmountInput(value: string): number | null {
  const text = value.trim().replaceAll(",", "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return null;
  const cents = Math.round(Number(text) * 100);
  return cents > 0 ? cents : null;
}

/** 一笔账的编辑区。compact 时只显示一行摘要，其余收起来 */
function draftFields(draft: Draft, options: { counted: boolean; compact: boolean; onPick?: () => void }) {
  const amount = h("input", {
    inputmode: "decimal", placeholder: "0.00", autocomplete: "off",
    value: draft.amountCents === null ? "" : String(draft.amountCents / 100),
  });
  const type = choice("收支", ["支出", "收入"] as const, draft.type);
  const likely = draft.category ? [] : matchCategories(draft.note);
  const category = choice("分类", CATEGORIES, draft.category, {
    class: "picker", show: (c) => [categoryIcon(c), h("span", { class: likely.includes(c) ? "likely" : "" }, c)],
    pick: () => { refresh(); options.onPick?.(); },
  });
  const date = h("input", { type: "date", value: draft.date, "aria-label": "日期" });
  const note = h("input", { maxlength: 100, value: draft.note });
  let decided = draft.counted !== undefined; // 用户点过，或本来就定好的，不再替他改
  // 用 onclick：它比外层的 refresh 先执行，onchange 要等 refresh 之后，刚点的勾会被改回去
  const counted = h("input", { type: "checkbox", checked: draft.counted ?? true, onclick: () => { decided = true; } });
  const why = h("small", {}, "存取钱、理财、还信用卡只是换个地方放，默认不算");
  const count = options.counted && h("label", { class: "check" }, counted, h("span", { class: "note" }, "计入收支统计", why));
  const error = h("p", { class: "error", role: "alert" });

  const summary = h("p", { class: "draft-line" });
  const refresh = () => {
    why.hidden = !isMove(note.value);
    if (!decided) counted.checked = why.hidden;
    const cents = parseAmountInput(amount.value);
    const day = isValidDate(date.value) && date.value !== today() && dayName(date.value, today());
    summary.replaceChildren(
      h("span", { class: "note" }, note.value || "没写备注", h("small", {}, [draft.category && category.value(), day].filter(Boolean).join(" · "))),
      h("strong", {}, `${type.value() === "收入" && (!count || counted.checked) ? "+" : ""}${cents === null ? "没填金额" : `${money(cents)} 元`}`));
  };
  refresh();

  const group = (label: string, ...content: HTMLElement[]) => h("div", { class: "field" }, h("span", {}, label), content);
  const rest = [field("备注", note), group("日期", h("div", { class: "days" }, date, h("div", {},
    ["今天", "昨天", "前天"].map((name, ago) => h("button", { type: "button", onclick: () => { date.value = addDays(today(), -ago); } }, name)))))];
  // 缺的分类直接摆出来；没认出是什么，收支也可能猜错，一起摆出来。已经认出来的收进“改一下”里
  const ask = options.compact && !draft.category;
  const sums = ask ? field("金额（元）", amount) : h("div", { class: "grid" }, field("金额（元）", amount), group("收支", type.element));
  const more = h("details", {}, h("summary", {}, ask ? "改金额、日期或备注" : "改一下"),
    sums, !ask && group("分类", category.element), rest);

  const element = h("fieldset", { class: "draft", oninput: refresh, onclick: refresh },
    options.compact ? [summary, ask && h("div", { class: "field" }, type.element), ask && category.element, count, more]
      : [sums, group("分类", category.element), ...rest, count],
    error);

  const read = (): Draft | null => {
    const cents = parseAmountInput(amount.value);
    const problem = cents === null ? "请填写金额，最多两位小数"
      : !category.value() ? "请选择分类"
      : !isValidDate(date.value) ? "请选择日期" : "";
    error.textContent = problem;
    if (problem) {
      more.open = Boolean(category.value()); // 出错的那一栏可能收起来了
      return null;
    }
    return {
      amountCents: cents, type: type.value() as TxType, category: category.value(),
      date: date.value, note: note.value.trim(), ...(options.counted && { counted: counted.checked }),
    };
  };
  return {
    element, read, picked: () => category.value() !== null,
    /** 缺金额时光标直接放进金额栏；不缺就不弹键盘 */
    focus: () => { if (draft.amountCents !== null) return false; amount.focus(); return true; },
  };
}

/** 打开编辑卡片。确认解析结果、手动记账、修改账单都用它；取消时返回 null。 */
export function openForm(options: FormOptions): Promise<Draft[] | null> {
  return new Promise((resolve) => {
    // 不等浏览器的 close 事件：页面不活跃时它会延迟，旧弹窗会多留一会儿
    const finish = (result: Draft[] | null) => {
      dialog.close();
      dialog.remove();
      resolve(result);
    };
    const submit = () => {
      const values = forms.map((form) => form.read());
      if (values.some((v) => v === null)) return;
      finish(values as Draft[]);
    };
    // 金额清楚的收成一行，一次好几笔时不用往下翻很久
    let forms = options.drafts.map((draft) => draftFields(draft, {
      counted: Boolean(options.counted) || draft.counted !== undefined,
      compact: Boolean(options.quick) || (options.drafts.length > 1 && draft.amountCents !== null),
      onPick: options.quick ? () => { if (forms.every((form) => form.picked())) submit(); } : undefined,
    }));
    const list = h("div", { class: "drafts" });

    const renderForms = () => list.replaceChildren(...forms.map((form) =>
      h("div", {}, form.element, forms.length > 1 && h("button", {
        type: "button", class: "link", onclick: () => { forms = forms.filter((f) => f !== form); save.hidden = false; renderForms(); },
      }, "不要这一笔"))));
    renderForms();

    const remove = options.onDelete && h("button", {
      type: "button", class: "danger",
      onclick: () => { finish(null); options.onDelete!(); }, // 删错了可以撤销，不用再确认
    }, "删除");

    // 点一下图标就存的卡片不放“保存”；展开改别的内容、或去掉一笔时才出现
    const save = h("button", { type: "submit", class: "primary", hidden: options.quick }, "保存");
    list.addEventListener("toggle", () => { save.hidden = false; }, true); // 展开的事件不冒泡，要在捕获阶段听

    const title = h("h2", { tabindex: "-1" }, options.title);
    const dialog = h("dialog", { onclose: () => finish(null) }, // 按 Esc 或切换页面时走这里
      h("form", { onsubmit: (event: Event) => { event.preventDefault(); submit(); } },
        title,
        options.message && h("p", { class: "notice" }, options.message),
        options.reasons?.length ? h("p", { class: "reasons" }, `需要确认：${options.reasons.join("；")}`) : null,
        list,
        options.quick && h("p", { class: "hint" }, `${forms.length > 1 ? "都选好就记上" : "点一下分类就记好"}，以后同样的说法会自动归类。`),
        h("div", { class: "actions" }, remove,
          h("button", { type: "button", onclick: () => finish(null) }, "取消"),
          save)));

    document.body.append(dialog);
    dialog.showModal();
    if (!forms[0]?.focus()) title.focus();
  });
}
