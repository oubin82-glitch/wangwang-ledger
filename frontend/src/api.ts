import type { Fallback } from "./parser";
import type { Category, Draft, TxType } from "./types";

interface ApiItem { amount: number | null; type: TxType; category: Category; date: string; note: string }

const CODE_KEY = "wangwang-access-code";

export function getAccessCode(): string {
  try { return localStorage.getItem(CODE_KEY) ?? ""; } catch { return ""; }
}

export function setAccessCode(code: string): void {
  if (code) localStorage.setItem(CODE_KEY, code);
  else localStorage.removeItem(CODE_KEY);
}

async function post(path: string, code: string, body?: unknown): Promise<any> {
  if (!navigator.onLine) throw new Error("现在没有网络");
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      // 请求头只能放英文字符，口令先编码
      headers: { "Content-Type": "application/json", "X-Access-Code": encodeURIComponent(code) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    throw new Error("连不上后端");
  }
  const isJson = response.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await response.json().catch(() => null) : null;
  if (!response.ok || !data) throw new Error(typeof data?.detail === "string" ? data.detail : "后端没有启动");
  return data;
}

export async function checkAccess(code: string): Promise<{ configured: boolean }> {
  return post("/api/check", code);
}

export const askModel: Fallback = async (text, today) => {
  const data = await post("/api/parse", getAccessCode(), {
    text, today, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai",
  });
  const drafts: Draft[] = (data.items as ApiItem[]).map((item) => ({
    amountCents: item.amount === null ? null : Math.round(item.amount * 100),
    type: item.type, category: item.category, date: item.date, note: item.note,
  }));
  return { drafts, parser: "模型" };
};
