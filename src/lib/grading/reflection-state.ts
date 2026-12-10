import {
  REFLECTION_AI_MAX_TRIES_PER_SUBMISSION,
  REFLECTION_AI_MINUTE_COOLDOWN_MS,
  REFLECTION_AI_RETRY_WINDOW_DAYS,
  REFLECTION_AI_STALE_MS,
} from "@/config/limits";
import { todayInTokyo } from "@/lib/dates";
import { countedTries } from "./ai-tries";
import type { Judgment } from "./grade";

export type ReflectionAiKind =
  | "none"
  | "judged_ai"
  | "judged_rule"
  | "judged_mentor"
  | "running"
  | "minute"
  | "day"
  | "mentor"
  | "retry";

/**
 * 考察の AI の状態（設計書 §7.2）。canRetry＝今［考察をもう一度採点する］を出してよいか。
 * retryAt＝状態が変わる時刻（minute はボタンを出す時刻、running は古くなってボタンが出る時刻）。画面はこの時刻に描き直す
 */
export interface ReflectionAiState {
  kind: ReflectionAiKind;
  canRetry: boolean;
  retryAt?: string;
}

const DAY_MS = 86_400_000;

/** 考察の判定（pending・by ai/rule・aiRev か aiTries のある最初の要素） */
export function findReflectionJudgment(judgments: Judgment[]): Judgment | undefined {
  return judgments.find(
    (j) =>
      j.status === "pending" ||
      j.by === "ai" ||
      j.by === "rule" ||
      j.aiRev !== undefined ||
      j.aiTries !== undefined,
  );
}

/**
 * 保存された考察の判定だけから画面の状態を決める（純関数。リロードしても同じ）。
 * §7.2 の表の行が重なるときのために、上から順に当てる。
 */
export function reflectionAiState(j: Judgment | undefined, now: Date, createdAt: string): ReflectionAiState {
  if (j === undefined) return { kind: "none", canRetry: false };
  if (j.by === "ai") return { kind: "judged_ai", canRetry: false };
  if (j.by === "rule") return { kind: "judged_rule", canRetry: false };
  if (j.by === "mentor") return { kind: "judged_mentor", canRetry: false };
  if (j.status !== "pending") return { kind: "none", canRetry: false };

  const nowMs = now.getTime();
  const tries = j.aiTries ?? [];
  const last = tries.length > 0 ? tries[tries.length - 1] : undefined;
  const lastAt = last === undefined ? NaN : Date.parse(last.at);

  if (last?.result === "running" && nowMs - lastAt <= REFLECTION_AI_STALE_MS) {
    return { kind: "running", canRetry: false, retryAt: new Date(lastAt + REFLECTION_AI_STALE_MS).toISOString() };
  }
  if (
    last?.result === "no_key" ||
    last?.result === "guarded" ||
    countedTries(tries) >= REFLECTION_AI_MAX_TRIES_PER_SUBMISSION ||
    nowMs - Date.parse(createdAt) > REFLECTION_AI_RETRY_WINDOW_DAYS * DAY_MS
  ) {
    return { kind: "mentor", canRetry: false };
  }
  if (last?.result === "rate_limited_minute" && !Number.isNaN(lastAt)) {
    const retryMs = lastAt + REFLECTION_AI_MINUTE_COOLDOWN_MS;
    return { kind: "minute", canRetry: nowMs >= retryMs, retryAt: new Date(retryMs).toISOString() };
  }
  if ((last?.result === "daily_cap" || last?.result === "rate_limited_day") && last.on === todayInTokyo(now)) {
    return { kind: "day", canRetry: false };
  }
  return { kind: "retry", canRetry: true };
}
