import "server-only";
import { reviewConfig } from "@/lib/review/client";
import { rateLimitScope, type RateLimitScope } from "@/lib/review/rate-limit";
import { codeCheck } from "./code-check";
import {
  buildHintMessages,
  buildHintRetryMessages,
  buildPhaseConsultMessages,
  buildPhaseConsultRetryMessages,
  type HintInput,
  type HintMessage,
  type PhaseConsultInput,
} from "./prompt";

export type HintOutcome =
  | { ok: true; text: string; rejected: string[]; model: string }
  | { ok: false; reason: "rate_limited"; scope: RateLimitScope; rejected: string[] }
  | { ok: false; reason: "no_key" | "error" | "timeout" | "code_only"; rejected: string[] };

/** AI 1 回の呼び出しの制限時間 */
const TIMEOUT_MS = 30_000;
/**
 * 作り直しも含めた AI の呼び出し全体の制限時間。/api/hint の maxDuration（60 秒）より短くして、
 * 前後の DB の読み書きの時間を残す（途中で打ち切られると、弾いた応答が保存されず、画面にも結果が返らない）
 */
export const HINT_TOTAL_BUDGET_MS = 45_000;
/** 残りがこれより短ければ、作り直しを頼まずに timeout とする */
const MIN_CALL_MS = 3_000;

const REGENERATE =
  "前の答えにはコードが多すぎました。コードの完成形や長いコードは書かないでください。考え方・調べるキーワード・エラー文の読み方・基礎期の関係する課題の案内だけで、短く、もう一度答えてください。コードを見せるなら 1〜2 行の一部だけにします。";
const PHASE_REGENERATE =
  "前の答えにはコードが多すぎました。この段階ではコードは書きません。文章も代わりに書かず、考えるための問いと絞り方のヒントだけで、短く、もう一度答えてください。";

type Call =
  | { kind: "text"; text: string }
  | { kind: "rate_limited"; scope: RateLimitScope }
  | { kind: "error" }
  | { kind: "timeout" };

function failure(c: Exclude<Call, { kind: "text" }>, rejected: string[]): Extract<HintOutcome, { ok: false }> {
  return c.kind === "rate_limited"
    ? { ok: false, reason: "rate_limited", scope: c.scope, rejected }
    : { ok: false, reason: c.kind, rejected };
}

/** ヒントで使うモデル。ヒントだけ別のモデルの枠を使いたいときは AI_HINT_MODEL（無ければレビューと同じモデル） */
export function hintModel(env: Record<string, string | undefined>): string {
  return env.AI_HINT_MODEL?.trim() || reviewConfig(env).model;
}

/**
 * ヒントを AI に頼む。コードが多い応答は弾いて 1 回だけ作り直させる。弾いた応答は rejected に入れて返す。
 * 作り直しも含めて全体で `budgetMs`（既定 45 秒）を超えない。超えそうなら timeout を返す。
 */
export async function requestHint(input: HintInput, deps: HintDeps = {}): Promise<HintOutcome> {
  return requestChecked(
    {
      messages: buildHintMessages(input),
      retryMessages: (first) => buildHintRetryMessages(input, first, REGENERATE),
      files: input.files,
    },
    deps,
  );
}

/**
 * 企画などの相談を AI に頼む。流れ（コードが多ければ 1 回だけ作り直す・全体の制限時間）は requestHint と同じ。
 * この段階ではコードを書かないので、学習者のファイルは無いものとして調べる。
 */
export async function requestPhaseConsult(input: PhaseConsultInput, deps: HintDeps = {}): Promise<HintOutcome> {
  return requestChecked(
    {
      messages: buildPhaseConsultMessages(input),
      retryMessages: (first) => buildPhaseConsultRetryMessages(input, first, PHASE_REGENERATE),
      files: {},
    },
    deps,
  );
}

type HintDeps = {
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
  budgetMs?: number;
  minCallMs?: number;
};

async function requestChecked(
  req: {
    messages: HintMessage[];
    retryMessages: (firstAnswer: string) => HintMessage[];
    /** コードの検査で「学習者のファイルにある行」として扱う中身 */
    files: Record<string, string>;
  },
  deps: HintDeps,
): Promise<HintOutcome> {
  const env = deps.env ?? process.env;
  const doFetch = deps.fetch ?? fetch;
  const { url, key } = reviewConfig(env);
  const model = hintModel(env);
  if (!key) return { ok: false, reason: "no_key", rejected: [] };
  const deadline = Date.now() + (deps.budgetMs ?? HINT_TOTAL_BUDGET_MS);
  const minCallMs = deps.minCallMs ?? MIN_CALL_MS;

  async function call(messages: HintMessage[]): Promise<Call> {
    const left = deadline - Date.now();
    if (left < minCallMs) return { kind: "timeout" };
    const signal = AbortSignal.timeout(Math.min(TIMEOUT_MS, left));
    try {
      const res = await doFetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({ model, messages, temperature: 0.3 }),
        signal,
      });
      if (res.status === 429) return { kind: "rate_limited", scope: rateLimitScope(res.headers) };
      if (!res.ok) return { kind: "error" };
      const data = (await res.json()) as {
        choices?: { message?: { content?: unknown } }[];
      };
      const text = data.choices?.[0]?.message?.content;
      return typeof text === "string" && text.trim() !== ""
        ? { kind: "text", text: text.trim() }
        : { kind: "error" };
    } catch {
      return signal.aborted ? { kind: "timeout" } : { kind: "error" };
    }
  }

  const rejected: string[] = [];

  const first = await call(req.messages);
  if (first.kind !== "text") return failure(first, rejected);
  if (codeCheck(first.text, req.files).ok) return { ok: true, text: first.text, rejected, model };
  rejected.push(first.text);

  const second = await call(req.retryMessages(first.text));
  if (second.kind !== "text") return failure(second, rejected);
  if (codeCheck(second.text, req.files).ok) return { ok: true, text: second.text, rejected, model };
  rejected.push(second.text);
  return { ok: false, reason: "code_only", rejected };
}
