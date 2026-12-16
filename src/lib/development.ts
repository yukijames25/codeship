import type { SupabaseClient } from "@supabase/supabase-js";
import { PHASE_IDS, PRE_IMPLEMENTATION_PHASES, getPhase, type PhaseId } from "@/lib/content/phase";
import { daysRemaining } from "@/lib/dates";
import type { ReviewResult } from "@/lib/review/result";

/** AI に送る本文の上限（字）。 */
export const REVIEW_BODY_MAX = 8000;
/** 保存できる本文の上限（字）。DB の check 制約と同じ。 */
export const SAVE_BODY_MAX = 50000;
/** 1人1日のレビュー回数の上限（日本時間の日で数え、unavailable も数える）。 */
export const DAILY_REVIEW_LIMIT = 20;
/** R3 で扱うアプリの番号（1本目だけ）。 */
export const APP_NO = 1;

export interface ArtifactRow {
  id: string;
  phase: PhaseId;
  body: string;
  created_at: string;
}

export interface ReviewRow {
  id: string;
  artifact_id: string;
  phase: PhaseId;
  status: "ok" | "unavailable";
  result: ReviewResult | null;
  model: string;
  created_at: string;
}

export interface PhaseStatus {
  phase: PhaseId;
  versions: number;
  latest: ArtifactRow | null;
  latestReview: ReviewRow | null;
  reviewed: boolean;
  /** レビューのあとに直して保存した（最新の版が、最新のレビューの版ではない） */
  changedSinceReview: boolean;
  unlocked: boolean;
}

function newestFirst<T extends { created_at: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

/** 振り返りを、プロジェクトの版が無いときに断る文。 */
export const RETRO_NEEDS_VERSION = "振り返りは、プロジェクトを一度「保存（版にする）」してから書けます";

/**
 * フェーズの状態を PHASE_IDS の順に返す。
 * plan は常に開いていて、実装の前のフェーズは、前のフェーズにレビューの行（ok でも unavailable でも）があれば開く。
 * 振り返り（retro）は、プロジェクトを一度でも版にしていれば（projectSaved）開く。
 */
export function phaseStatuses(
  artifacts: ArtifactRow[],
  reviews: ReviewRow[],
  { projectSaved = false }: { projectSaved?: boolean } = {},
): PhaseStatus[] {
  const statuses: PhaseStatus[] = [];
  PHASE_IDS.forEach((phase, i) => {
    const mine = newestFirst(artifacts.filter((a) => a.phase === phase));
    const myReviews = newestFirst(reviews.filter((r) => r.phase === phase));
    statuses.push({
      phase,
      versions: mine.length,
      latest: mine[0] ?? null,
      latestReview: myReviews[0] ?? null,
      reviewed: myReviews.length > 0,
      changedSinceReview: !!mine[0] && !!myReviews[0] && myReviews[0].artifact_id !== mine[0].id,
      unlocked: phase === "retro" ? projectSaved : i === 0 || statuses[i - 1].reviewed,
    });
  });
  return statuses;
}

/**
 * 次に進むフェーズ（実装の前のフェーズのうち、最初のレビューを受けていないもの）。全部済んでいれば null。
 * 振り返りは返さない（実装のあとに書くので、ホームの「次は…」には出さない）。
 */
export function nextPhase(statuses: PhaseStatus[]): PhaseId | null {
  const pre: readonly PhaseId[] = PRE_IMPLEMENTATION_PHASES;
  return statuses.find((s) => pre.includes(s.phase) && !s.reviewed)?.phase ?? null;
}

/** 振り返りを書けるか（プロジェクトを一度でも版にしたか）。project_versions に自分の行が1つでもあれば true。読めなければ例外。 */
export async function canWriteRetro(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await supabase.from("project_versions").select("id").eq("user_id", userId).limit(1);
  if (error) throw new Error(`project_versions: ${error.message}`);
  return (data ?? []).length > 0;
}

/** 残り日数の表示。目標日が無ければ「未設定」。 */
export function remainingDaysLabel(targetEndDate: string | null, now: Date = new Date()): string {
  if (!targetEndDate) return "未設定";
  const days = daysRemaining(targetEndDate, now);
  return days >= 0 ? `残り ${days} 日` : `目標の終了日を ${-days} 日過ぎています`;
}

/** レビューのあとに直して、まだその版のレビューを受けていないときの状態の名前。 */
export const CHANGED_LABEL = "直した版はレビュー前";

/** ホームに出すフェーズの状態。 */
export function phaseStatusLabel(
  status: PhaseStatus,
): "未着手" | "保存済み" | "レビュー済み" | typeof CHANGED_LABEL {
  if (status.changedSinceReview) return CHANGED_LABEL;
  if (status.reviewed) return "レビュー済み";
  if (status.versions > 0) return "保存済み";
  return "未着手";
}

export type NextStep =
  | { kind: "phase"; phase: PhaseId }
  | { kind: "project"; href: string }
  | { kind: "home"; href: string };

/** そのフェーズのレビューを受けたあとに進む先。タスク分解のあとは実装の画面、振り返りのあとはホーム。 */
export function nextStepAfter(phase: PhaseId): NextStep {
  if (phase === "retro") return { kind: "home", href: "/" };
  const pre: readonly PhaseId[] = PRE_IMPLEMENTATION_PHASES;
  const next = pre[pre.indexOf(phase) + 1];
  return next ? { kind: "phase", phase: next } : { kind: "project", href: "/development/project" };
}

/** フェーズの名前（ふだんはフェーズの YAML から読む。テストでは差しかえる） */
type TitleOf = (id: PhaseId) => string;
const phaseTitle: TitleOf = (id) => getPhase(id).title;

/** レビューを受けたあとに出す「次へ」のリンク。ページの上とレビューのすぐ下で同じものを使う */
export function nextStepLink(phase: PhaseId, titleOf: TitleOf = phaseTitle): { href: string; label: string } {
  const next = nextStepAfter(phase);
  if (next.kind === "phase") return { href: `/development/${next.phase}`, label: `次は${titleOf(next.phase)}へ` };
  if (next.kind === "project") return { href: next.href, label: "次は実装へ" };
  return { href: next.href, label: "ホームへ戻る" };
}

/**
 * 実装の画面に出す注意。実装の前のフェーズで、まだレビューを受けていないものがあれば、その最初のフェーズへ案内する。
 * 止めはしない（すでに実装を始めた人も使えるように）。全部済んでいれば null。
 */
export function reviewFirstLink(
  statuses: PhaseStatus[],
  titleOf: TitleOf = phaseTitle,
): { href: string; text: string; label: string } | null {
  const phase = nextPhase(statuses);
  if (!phase) return null;
  const title = titleOf(phase);
  return { href: `/development/${phase}`, text: `先に${title}のレビューを受けましょう`, label: `${title}へ` };
}

/**
 * この段階を保存したあとに直された、前の段階（実装の前の段階だけ）。PHASE_IDS の順。
 * この段階にまだ版が無いとき・振り返りのときは空（合わせて見直す相手がない）。
 */
export function changedBefore(statuses: PhaseStatus[], phase: PhaseId): PhaseId[] {
  const pre: readonly PhaseId[] = PRE_IMPLEMENTATION_PHASES;
  const me = statuses.find((s) => s.phase === phase);
  if (!me?.latest || !pre.includes(phase)) return [];
  const mine = Date.parse(me.latest.created_at);
  const index = PHASE_IDS.indexOf(phase);
  return statuses
    .filter((s) => PHASE_IDS.indexOf(s.phase) < index && pre.includes(s.phase))
    .filter((s) => s.latest && Date.parse(s.latest.created_at) > mine)
    .map((s) => s.phase);
}
