import "server-only";
import { rateLimitScope, type RateLimitScope } from "@/lib/review/rate-limit";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type ChatCall =
  | { kind: "text"; text: string; totalTokens?: number }
  | { kind: "rate_limited"; scope: RateLimitScope }
  | { kind: "error" }
  | { kind: "timeout" };

/**
 * AI（OpenAI 互換の chat completions）を 1 回だけ呼び、JSON の形の出力を求める。
 * 429 はどちらの枠か、時間切れ、そのほかの失敗を分けて返す。投げない。送り直しはしない。
 */
export async function chatJson(
  messages: ChatMessage[],
  opts: {
    url: string;
    model: string;
    key: string;
    temperature: number;
    timeoutMs: number;
    fetch?: typeof fetch;
  },
): Promise<ChatCall> {
  const doFetch = opts.fetch ?? fetch;
  try {
    const res = await doFetch(opts.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.key}`,
      },
      body: JSON.stringify({
        model: opts.model,
        messages,
        temperature: opts.temperature,
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
    if (res.status === 429) return { kind: "rate_limited", scope: rateLimitScope(res.headers) };
    if (!res.ok) return { kind: "error" };
    const data = (await res.json()) as {
      choices?: { message?: { content?: unknown } }[];
      usage?: { total_tokens?: unknown };
    };
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string") return { kind: "error" };
    const total = data.usage?.total_tokens;
    return typeof total === "number" && Number.isFinite(total)
      ? { kind: "text", text, totalTokens: total }
      : { kind: "text", text };
  } catch (e) {
    const name = (e as { name?: string } | null)?.name;
    return name === "TimeoutError" || name === "AbortError" ? { kind: "timeout" } : { kind: "error" };
  }
}
