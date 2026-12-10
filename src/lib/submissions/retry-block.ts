import { REFLECTION_AI_MINUTE_COOLDOWN_MS, REFLECTION_AI_STALE_MS } from "@/config/limits";
import type { ReflectionRefusal } from "@/lib/grading/reflection-service";

/**
 * 再採点を断られたあと、このページで［考察をもう一度採点する］を止めておく間。
 * until＝止めるのをやめる時刻（ms）。null ならこのページではずっと出さない。
 * waiting＝ほかの採点が動いている（ボタンの場所に「採点しています…」を出す）
 */
export interface RetryBlock {
  until: number | null;
  waiting: boolean;
}

// 型と同じ並び。抜けや余りがあれば型のエラーになる
const REFUSAL_KEYS: Record<ReflectionRefusal, true> = {
  not_found: true,
  not_latest: true,
  too_old: true,
  running: true,
  row_cap: true,
  daily_cap: true,
  cooldown: true,
};

/** API の本文の reason が、知っている断りの理由か */
export function isReflectionRefusal(v: unknown): v is ReflectionRefusal {
  return typeof v === "string" && Object.hasOwn(REFUSAL_KEYS, v);
}

/** 断られた理由から、ボタンを止める間を決める（純関数） */
export function retryBlockAfter(reason: ReflectionRefusal, now: number): RetryBlock {
  switch (reason) {
    case "cooldown":
      return { until: now + REFLECTION_AI_MINUTE_COOLDOWN_MS, waiting: false };
    case "running":
      // 古くなれば server も押せる状態にもどる
      return { until: now + REFLECTION_AI_STALE_MS, waiting: true };
    case "daily_cap":
    case "row_cap":
    case "too_old":
    case "not_latest":
    case "not_found":
      return { until: null, waiting: false };
  }
}
