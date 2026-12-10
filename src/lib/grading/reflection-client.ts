import "server-only";
import { REFLECTION_AI_BUDGET_MS } from "@/config/limits";
import { chatJson, type ChatCall, type ChatMessage } from "@/lib/ai/chat";
import { MIN_SECOND_CALL_MS, reviewConfig } from "@/lib/review/client";
import type { RateLimitScope } from "@/lib/review/rate-limit";
import { buildReflectionFixMessages, buildReflectionMessages, type ReflectionPromptInput } from "./reflection-prompt";
import { parseReflectionText, type ParsedVerdict } from "./reflection-result";

/** 1 回目の呼び出しの上限（設計 2026-12-10 §4） */
const FIRST_CALL_MAX_MS = 15_000;

export type ReflectionAiOutcome =
  | { status: "ok"; verdicts: ParsedVerdict[]; model: string; totalTokens?: number }
  | {
      status: "unavailable";
      reason: "no_key" | "rate_limited" | "timeout" | "error" | "invalid";
      /** reason が rate_limited のときだけ: 1 分の枠か 1 日の枠か */
      scope?: RateLimitScope;
      model: string;
    };

/** 考察の採点に使うモデル。AI_GRADING_MODEL が無ければレビューと同じモデル（§5.3） */
export function reflectionModel(env: Record<string, string | undefined>): string {
  return env.AI_GRADING_MODEL?.trim() || reviewConfig(env).model;
}

/**
 * 考察の AI 採点を 1 回する（§5.3）。1 回目の出力の形がくずれたときだけ、形を直すだけの 2 回目を呼ぶ。
 * 2 回目には考察・コード・課題文を送らない。投げない。
 */
export async function requestReflectionVerdicts(
  input: ReflectionPromptInput,
  deps: {
    fetch?: typeof fetch;
    env?: Record<string, string | undefined>;
    now?: () => number;
    budgetMs?: number;
  } = {},
): Promise<ReflectionAiOutcome> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;
  const { url, key } = reviewConfig(env);
  const model = reflectionModel(env);
  if (!key) return { status: "unavailable", reason: "no_key", model };
  const apiKey = key;

  const criterionIds = input.criteria.map((c) => c.id);
  if (criterionIds.length === 0) return { status: "unavailable", reason: "invalid", model };
  const candidateIds = input.candidates.map((c) => c.id);
  const learnerText = [input.code.html, input.code.css, input.code.js, input.reflection].join("\n");
  const deadline = now() + (deps.budgetMs ?? REFLECTION_AI_BUDGET_MS);

  function call(messages: ChatMessage[], maxMs: number): Promise<ChatCall> {
    return chatJson(messages, {
      url,
      model,
      key: apiKey,
      temperature: 0,
      timeoutMs: maxMs,
      fetch: deps.fetch,
    });
  }

  function failed(c: Exclude<ChatCall, { kind: "text" }>): ReflectionAiOutcome {
    if (c.kind === "rate_limited") return { status: "unavailable", reason: "rate_limited", scope: c.scope, model };
    return { status: "unavailable", reason: c.kind, model };
  }

  let tokens: number | undefined;
  function ok(verdicts: ParsedVerdict[]): ReflectionAiOutcome {
    return tokens === undefined ? { status: "ok", verdicts, model } : { status: "ok", verdicts, model, totalTokens: tokens };
  }
  function addTokens(c: { totalTokens?: number }) {
    if (c.totalTokens !== undefined) tokens = (tokens ?? 0) + c.totalTokens;
  }

  const firstLeft = deadline - now();
  if (firstLeft <= 0) return { status: "unavailable", reason: "timeout", model };
  const first = await call(buildReflectionMessages(input), Math.min(FIRST_CALL_MAX_MS, firstLeft));
  if (first.kind !== "text") return failed(first);
  addTokens(first);
  const v1 = parseReflectionText(first.text, criterionIds, candidateIds, learnerText);
  if (v1) return ok(v1);

  const secondLeft = deadline - now();
  if (secondLeft < MIN_SECOND_CALL_MS) return { status: "unavailable", reason: "timeout", model };
  const second = await call(buildReflectionFixMessages(first.text, candidateIds), Math.min(FIRST_CALL_MAX_MS, secondLeft));
  if (second.kind !== "text") return failed(second);
  addTokens(second);
  const v2 = parseReflectionText(second.text, criterionIds, candidateIds, learnerText);
  if (v2) return ok(v2);
  return { status: "unavailable", reason: "invalid", model };
}
