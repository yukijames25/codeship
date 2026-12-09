import "server-only";
import { buildReviewMessages, type ReviewInput } from "./prompt";
import { parseReviewText, type ReviewResult } from "./result";

export type ReviewOutcome =
  | { status: "ok"; result: ReviewResult; model: string }
  | {
      status: "unavailable";
      reason: "no_key" | "rate_limited" | "error" | "invalid";
      model: string;
    };

const DEFAULT_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MODEL = "openai/gpt-oss-120b";
const TIMEOUT_MS = 30_000;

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
type Call = { kind: "text"; text: string } | { kind: "rate_limited" } | { kind: "error" };

export async function requestReview(
  input: ReviewInput,
  deps: { fetch?: typeof fetch; env?: Record<string, string | undefined> } = {},
): Promise<ReviewOutcome> {
  const env = deps.env ?? process.env;
  const doFetch = deps.fetch ?? fetch;
  const { url, model, key } = reviewConfig(env);
  if (!key) return { status: "unavailable", reason: "no_key", model };

  async function call(messages: Message[]): Promise<Call> {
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
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 429) return { kind: "rate_limited" };
      if (!res.ok) return { kind: "error" };
      const data = (await res.json()) as {
        choices?: { message?: { content?: unknown } }[];
      };
      const text = data.choices?.[0]?.message?.content;
      return typeof text === "string" ? { kind: "text", text } : { kind: "error" };
    } catch {
      return { kind: "error" };
    }
  }

  const ids = input.criteria.map((c) => c.id);
  const messages: Message[] = buildReviewMessages(input);

  const first = await call(messages);
  if (first.kind === "rate_limited") return { status: "unavailable", reason: "rate_limited", model };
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
  const second = await call(retry);
  if (second.kind === "rate_limited") return { status: "unavailable", reason: "rate_limited", model };
  if (second.kind === "error") return { status: "unavailable", reason: "error", model };
  const r2 = parseReviewText(second.text, ids, input.body);
  if (r2) return { status: "ok", result: r2, model };
  return { status: "unavailable", reason: "invalid", model };
}
