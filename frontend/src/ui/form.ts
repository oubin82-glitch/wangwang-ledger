import { isValidDate } from "../parser/date";
import { CATEGORIES, type Category, type Draft, type TxType } from "../types";
import { field, h, select } from "./dom";

export type FormDraft = Draft & { counted?: boolean };

interface FormOptions {
  title: string;
  drafts: FormDraft[];
  /** 需要确认的原因 */
  reasons?: string[];
  message?: string;
  /** 编辑已有账单时显示“计入收支”和删除按钮 */
  onDelete?: () => void;
}

export function parseAmountInput(value: string): number | null {
  const text = value.trim().replaceAll(",", "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return null;
  const cents = Math.round(Number(text) * 100);
  return cents > 0 ? cents : null;
}

function draftFields(draft: FormDraft, showCounted: boolean) {
  const amount = h("input", {
    inputmode: "decimal", placeholder: "0.00", autocomplete: "off",
    value: draft.amountCents === null ? "" : String(draft.amountCents / 100),
  });
  const type = select(["支出", "收入"], draft.type);
  const category = select(["", ...CATEGORIES], draft.category ?? "");
  const date = h("input", { type: "date", value: draft.date });
  const note = h("input", { maxlength: 100, value: draft.note });
  const counted = h("input", { type: "checkbox", checked: draft.counted ?? true });
  const error = h("p", { class: "error", role: "alert" });

  const element = h("fieldset", { class: "draft" },
    h("div", { class: "grid" },
      field("金额（元）", amount), field("收支", type), field("分类", category), field("日期", date)),
    field("备注", note),
    showCounted && h("label", { class: "check" }, counted, "计入收支统计"),
    error);

  const read = (): FormDraft | null => {
    const cents = parseAmountInput(amount.value);
    const problem = cents === null ? "请填写金额，最多两位小数"
      : !category.value ? "请选择分类"
      : !isValidDate(date.value) ? "请选择日期" : "";
    error.textContent = problem;
    if (problem) return null;
    return {
      amountCents: cents, type: type.value as TxType, category: category.value as Category,
      date: date.value, note: note.value.trim(), ...(showCounted && { counted: counted.checked }),
    };
  };
  return { element, read, focus: () => (draft.amountCents === null ? amount : !draft.category ? category : null)?.focus() };
}

/** 打开编辑卡片。确认解析结果、手动记账、修改账单都用它；取消时返回 null。 */
export function openForm(options: FormOptions): Promise<FormDraft[] | null> {
  return new Promise((resolve) => {
    // 不等浏览器的 close 事件：页面不活跃时它会延迟，旧弹窗会多留一会儿
    const finish = (result: FormDraft[] | null) => {
      dialog.close();
      dialog.remove();
      resolve(result);
    };
    let forms = options.drafts.map((draft) => draftFields(draft, Boolean(options.onDelete)));
    const list = h("div", { class: "drafts" });

    const renderForms = () => list.replaceChildren(...forms.map((form) =>
      h("div", {}, form.element, forms.length > 1 && h("button", {
        type: "button", class: "link", onclick: () => { forms = forms.filter((f) => f !== form); renderForms(); },
      }, "不要这一笔"))));
    renderForms();

    const remove = options.onDelete && h("button", {
      type: "button", class: "danger",
      onclick: (event: Event) => {
        const button = event.currentTarget as HTMLButtonElement;
        if (button.dataset.armed) { finish(null); options.onDelete!(); }
        else { button.dataset.armed = "1"; button.textContent = "再点一次删除"; }
      },
    }, "删除");

    const dialog = h("dialog", { onclose: () => finish(null) }, // 按 Esc 或切换页面时走这里
      h("form", {
        onsubmit: (event: Event) => {
          event.preventDefault();
          const values = forms.map((form) => form.read());
          if (values.some((v) => v === null)) return;
          finish(values as FormDraft[]);
        },
      },
      h("h2", {}, options.title),
      options.message && h("p", { class: "notice" }, options.message),
      options.reasons?.length ? h("p", { class: "reasons" }, `需要确认：${options.reasons.join("；")}`) : null,
      list,
      h("div", { class: "actions" }, remove,
        h("button", { type: "button", onclick: () => finish(null) }, "取消"),
        h("button", { type: "submit", class: "primary" }, "保存"))));

    document.body.append(dialog);
    dialog.showModal();
    forms[0]?.focus();
  });
}
