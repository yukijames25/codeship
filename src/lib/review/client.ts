import "server-only";
import { buildReviewMessages, type ReviewInput } from "./prompt";
import { rateLimitScope, type RateLimitScope } from "./rate-limit";
import { parseReviewText, type ReviewResult } from "./result";

export type ReviewOutcome =
  | { status: "ok"; result: ReviewResult; model: string }
  | {
      status: "unavailable";
      reason: "no_key" | "rate_limited" | "error" | "invalid" | "timeout";
      model: string;
      /** reason が rate_limited のときだけ: 1 分の枠か 1 日の枠か */
      scope?: RateLimitScope;
    };

const DEFAULT_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MODEL = "openai/gpt-oss-120b";
const TIMEOUT_MS = 30_000;
/** AI 呼び出し全体の持ち時間（関数の上限 60 秒に、DB の処理の分を残す） */
export const TOTAL_BUDGET_MS = 45_000;
/** 2 回目はこれより残りが少なければ呼ばない */
export const MIN_SECOND_CALL_MS = 3_000;

/** レビューと接続確認で使う、AI の呼び先・モデル・鍵（環境変数から。URL とモデルには既定値がある） */
export function reviewConfig(env: Record<string, string | undefined>): {
  url: string;
  model: string;
  key: string | undefined;
} {
  return {
    url: env.AI_REVIEW_URL || DEFAULT_URL,
    model: env.AI_REVIEW_MODEL || DEFAULT_MODEL,
    // 貼りつけたときの前後の空白・改行で 401 になるのを防ぐ
    key: env.GROQ_API_KEY?.trim() || undefined,
  };
}

type Message = { role: "system" | "user" | "assistant"; content: string };
type Call =
  | { kind: "text"; text: string }
  | { kind: "rate_limited"; scope: RateLimitScope }
  | { kind: "error" }
  | { kind: "timeout" };

export async function requestReview(
  input: ReviewInput,
  deps: { fetch?: typeof fetch; env?: Record<string, string | undefined> } = {},
): Promise<ReviewOutcome> {
  const env = deps.env ?? process.env;
  const doFetch = deps.fetch ?? fetch;
  const { url, model, key } = reviewConfig(env);
  if (!key) return { status: "unavailable", reason: "no_key", model };

  const deadline = Date.now() + TOTAL_BUDGET_MS;

  async function call(messages: Message[]): Promise<Call> {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return { kind: "timeout" };
    try {
      const res = await doFetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.2,
          response_format: { type: "json_object" },
        }),
        signal: AbortSignal.timeout(Math.min(TIMEOUT_MS, remaining)),
      });
      if (res.status === 429) return { kind: "rate_limited", scope: rateLimitScope(res.headers) };
      if (!res.ok) return { kind: "error" };
      const data = (await res.json()) as {
        choices?: { message?: { content?: unknown } }[];
      };
      const text = data.choices?.[0]?.message?.content;
      return typeof text === "string" ? { kind: "text", text } : { kind: "error" };
    } catch (e) {
      const name = (e as { name?: string } | null)?.name;
      return name === "TimeoutError" || name === "AbortError" ? { kind: "timeout" } : { kind: "error" };
    }
  }

  const ids = input.criteria.map((c) => c.id);
  const messages: Message[] = buildReviewMessages(input);

  const first = await call(messages);
  if (first.kind === "rate_limited") return { status: "unavailable", reason: "rate_limited", model, scope: first.scope };
  if (first.kind === "timeout") return { status: "unavailable", reason: "timeout", model };
  if (first.kind === "error") return { status: "unavailable", reason: "error", model };
  const r1 = parseReviewText(first.text, ids, input.body);
  if (r1) return { status: "ok", result: r1, model };

  const retry: Message[] = [
    ...messages,
    { role: "assistant", content: first.text },
    {
      role: "user",
      content:
        "前の出力は形が違うか、本文を書き写していました。指定した JSON の形で、すべての基準を入れ、本文を書き写さないで、もう一度だけ出力してください。",
    },
  ];
  if (deadline - Date.now() < MIN_SECOND_CALL_MS) return { status: "unavailable", reason: "timeout", model };
  const second = await call(retry);
  if (second.kind === "timeout") return { status: "unavailable", reason: "timeout", model };
  if (second.kind === "rate_limited") return { status: "unavailable", reason: "rate_limited", model, scope: second.scope };
  if (second.kind === "error") return { status: "unavailable", reason: "error", model };
  const r2 = parseReviewText(second.text, ids, input.body);
  if (r2) return { status: "ok", result: r2, model };
  return { status: "unavailable", reason: "invalid", model };
}
