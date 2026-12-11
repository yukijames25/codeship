import "server-only";
import { hintModel } from "@/lib/hint/client";
import { reviewConfig } from "./client";
import { rateLimitScope, type RateLimitScope } from "./rate-limit";

const TIMEOUT_MS = 15_000;

export type AiCheckOutcome =
  | { kind: "ok"; model: string }
  | { kind: "no_key" }
  | { kind: "rate_limited"; scope: RateLimitScope }
  | { kind: "http_error"; status: number }
  | { kind: "exception"; name: string };

type Deps = { fetch?: typeof fetch; env?: Record<string, string | undefined> };

/** 1 つのモデルに、ごく短い依頼を 1 回だけ送る。鍵も応答の本文も返さない。 */
async function probe(url: string, key: string, model: string, doFetch: typeof fetch): Promise<AiCheckOutcome> {
  try {
    const res = await doFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "OK とだけ返してください" }],
        max_tokens: 16,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // 本文は読まずに捨てる（画面にもログにも出さない）。429 のときは retry-after のヘッダーだけ見る
    await res.body?.cancel().catch(() => {});
    if (res.ok) return { kind: "ok", model };
    if (res.status === 429) return { kind: "rate_limited", scope: rateLimitScope(res.headers) };
    return { kind: "http_error", status: res.status };
  } catch (e) {
    return { kind: "exception", name: e instanceof Error ? e.name : typeof e };
  }
}

/**
 * レビューと同じ設定（AI_REVIEW_URL / AI_REVIEW_MODEL / GROQ_API_KEY）で、ごく短い依頼を1回だけ送る。
 * 鍵も応答の本文も返さない（返すのは結果の種類・HTTP ステータス・例外の種類だけ）。
 */
export async function checkAiConnection(deps: Deps = {}): Promise<AiCheckOutcome> {
  const { url, model, key } = reviewConfig(deps.env ?? process.env);
  if (!key) return { kind: "no_key" };
  return probe(url, key, model, deps.fetch ?? fetch);
}

/**
 * AI_HINT_MODEL でヒントだけ別のモデルにしているときだけ、そのモデルにも 1 回送る。
 * 分けていない（無い・レビューと同じ）なら null（送らない）。
 */
export async function checkHintModelConnection(deps: Deps = {}): Promise<AiCheckOutcome | null> {
  const env = deps.env ?? process.env;
  const { url, model: reviewModel, key } = reviewConfig(env);
  const model = hintModel(env);
  if (model === reviewModel) return null;
  if (!key) return { kind: "no_key" };
  return probe(url, key, model, deps.fetch ?? fetch);
}

/** 結果を、メンターに見せるやさしい日本語にする。 */
export function aiCheckMessage(outcome: AiCheckOutcome): { text: string; ok: boolean } {
  switch (outcome.kind) {
    case "ok":
      return { text: `動きました（${outcome.model}）`, ok: true };
    case "no_key":
      return { text: "キーが設定されていません（Vercel の GROQ_API_KEY を確認し、再デプロイしてください）", ok: false };
    case "rate_limited":
      return outcome.scope === "day"
        ? { text: "今日の無料枠を使い切りました。明日まで待ってください", ok: false }
        : { text: "1 分の回数制限にかかりました。1 分ほど待てば直ります", ok: false };
    case "http_error":
      if (outcome.status === 401) {
        return {
          text: "エラー（HTTP 401）: キーが正しくありません（Groq でキーを作り直し、Vercel の GROQ_API_KEY に貼り直して再デプロイしてください）",
          ok: false,
        };
      }
      return { text: `エラー（HTTP ${outcome.status}）`, ok: false };
    case "exception":
      return { text: `エラー（${outcome.name}）`, ok: false };
  }
}
