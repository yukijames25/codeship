import { todayInTokyo } from "@/lib/dates";
import type { AiTry, Judgment } from "./grade";

/** 行の 3 回・1 日の上限に数える結果（Groq を実際に呼んだ、または呼んだかもしれない。設計書 §8.1） */
const COUNTED: ReadonlySet<string> = new Set(["running", "ok", "timeout", "error", "invalid", "guarded"]);

/** 数える試行か。no_key・daily_cap・rate_limited_* と知らない値は数えない */
export function isCountedTry(result: AiTry["result"]): boolean {
  return COUNTED.has(result);
}

/** 試行の記録を 1 件作る。on は at を日本時間にした日付 */
export function makeTry(now: Date, result: AiTry["result"]): AiTry {
  return { at: now.toISOString(), on: todayInTokyo(now), result };
}

/**
 * 新しい試行を足す。running は置きかえない（必ず 1 件増える）。
 * 数えない結果は、最後が数えない結果のときだけそれを置きかえる（数えない結果は最後の 1 件だけ残す。§8.1）
 */
export function appendTry(tries: AiTry[] | undefined, next: AiTry): AiTry[] {
  const list = tries ?? [];
  const last = list[list.length - 1];
  if (!isCountedTry(next.result) && last !== undefined && !isCountedTry(last.result)) {
    return [...list.slice(0, -1), next];
  }
  return [...list, next];
}

/** 自分が予約した running を、その予約の結果で置きかえる。最後が running でなければ足す（appendTry と同じ） */
export function resolveRunning(tries: AiTry[] | undefined, result: AiTry): AiTry[] {
  const list = tries ?? [];
  if (list.length > 0 && list[list.length - 1].result === "running") return [...list.slice(0, -1), result];
  return appendTry(list, result);
}

/**
 * 自分が予約した running を取り消し、数えない結果（daily_cap など）を足す（予約のあとの数え直しで下がるとき）。
 * 最後の running を消してから appendTry するので、数えない結果は最後の 1 件だけ、の決まりを守る
 */
export function cancelReservation(tries: AiTry[] | undefined, result: AiTry): AiTry[] {
  const list = tries ?? [];
  const rest = list.length > 0 && list[list.length - 1].result === "running" ? list.slice(0, -1) : list;
  return appendTry(rest, result);
}

function mapTargets(
  judgments: Judgment[],
  criterionIds: string[],
  update: (tries: AiTry[] | undefined) => AiTry[],
): Judgment[] {
  const ids = new Set(criterionIds);
  return judgments.map((j) =>
    ids.has(j.criterionId) ? { ...j, aiTries: update(j.aiTries), aiRev: (j.aiRev ?? 0) + 1 } : j,
  );
}

/** 対象の要素に試行を足し（appendTry）、aiRev を 1 増やす。予約・数えない結果の書き込みに使う */
export function withAiTry(judgments: Judgment[], criterionIds: string[], next: AiTry): Judgment[] {
  return mapTargets(judgments, criterionIds, (tries) => appendTry(tries, next));
}

/** 対象の要素の予約を結果で置きかえ（resolveRunning）、aiRev を 1 増やす。予約の結果の書き込みに使う */
export function withAiResult(judgments: Judgment[], criterionIds: string[], result: AiTry): Judgment[] {
  return mapTargets(judgments, criterionIds, (tries) => resolveRunning(tries, result));
}

/** 対象の要素の予約を取り消して数えない結果にし（cancelReservation）、aiRev を 1 増やす */
export function withAiCancel(judgments: Judgment[], criterionIds: string[], result: AiTry): Judgment[] {
  return mapTargets(judgments, criterionIds, (tries) => cancelReservation(tries, result));
}

/** 数えた試行の数 */
export function countedTries(tries: AiTry[] | undefined): number {
  return (tries ?? []).filter((t) => isCountedTry(t.result)).length;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** 1 行の judgments から、on が todayTokyo の数えた試行の数を出す。壊れた要素は捨てる */
function countRowToday(judgments: unknown, todayTokyo: string): number {
  if (!Array.isArray(judgments)) return 0;
  // 1 回の呼び出しは対象の ai 基準すべてに同じ試行（同じ at）を書くので、行の中では at で 1 回にまとめる
  const seen = new Set<string>();
  for (const j of judgments) {
    if (!isObject(j) || !Array.isArray(j.aiTries)) continue;
    for (const t of j.aiTries) {
      if (!isObject(t)) continue;
      const { at, on, result } = t;
      if (typeof at !== "string" || typeof on !== "string" || typeof result !== "string") continue;
      if (on !== todayTokyo || !isCountedTry(result as AiTry["result"])) continue;
      seen.add(at);
    }
  }
  return seen.size;
}

/** 今日（日本時間）の数えた試行を、この人（mine）と全員（all）に分けて数える（§8.2） */
export function countAiTriesToday(
  rows: { user_id: string; judgments: unknown }[],
  userId: string,
  todayTokyo: string,
): { mine: number; all: number } {
  let mine = 0;
  let all = 0;
  for (const row of rows) {
    const n = countRowToday(row.judgments, todayTokyo);
    all += n;
    if (row.user_id === userId) mine += n;
  }
  return { mine, all };
}
