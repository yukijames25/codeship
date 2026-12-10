import {
  REFLECTION_AI_DAILY_LIMIT_ALL,
  REFLECTION_AI_DAILY_LIMIT_PER_USER,
  REFLECTION_AI_MAX_TRIES_PER_SUBMISSION,
  REFLECTION_AI_MINUTE_COOLDOWN_MS,
  REFLECTION_AI_RETRY_WINDOW_DAYS,
  REFLECTION_AI_STALE_MS,
} from "@/config/limits";
import type { MistakeBank } from "@/lib/content/mistake";
import type { Assignment } from "@/lib/content/schema";
import { todayInTokyo } from "@/lib/dates";
import { toJudgment } from "@/lib/submissions/history";
import { countedTries, makeTry, withAiCancel, withAiResult, withAiTry } from "./ai-tries";
import {
  applyAiJudgments,
  scoreFromJudgments,
  type AiTry,
  type AiVerdict,
  type GradeResult,
  type Judgment,
} from "./grade";
import type { ReflectionAiOutcome } from "./reflection-client";
import { looksLikeInstruction } from "./reflection-guard";
import { buildReflectionInput, type ReflectionPromptInput } from "./reflection-prompt";
import { findReflectionJudgment, reflectionAiState, type ReflectionAiState } from "./reflection-state";

/** gradeReflection が読む提出の行（設計書 §9.2-1） */
export interface ReflectionRow {
  id: string;
  userId: string;
  assignmentId: string;
  contentVersion: string;
  html: string;
  css: string;
  js: string;
  reflection: string;
  judgments: unknown;
  /** 行の点数。読めない要素のある行は計算し直せないので、この値のまま書き戻す */
  score: number;
  maxScore: number;
  status: string;
  createdAt: string;
}

/** 比べて書く（§9.1）ときの、考察の判定 1 つ分の条件 */
export interface CasGuard {
  index: number;
  criterionId: string;
  prevRev: number | null;
}

export interface ReflectionServiceDeps {
  loadRow(id: string, userId: string): Promise<ReflectionRow | null>;
  latestSubmissionId(userId: string, assignmentId: string): Promise<string | null>;
  countReflectionAiToday(userId: string, todayTokyo: string): Promise<{ mine: number; all: number }>;
  /** §9.1。0 行なら false。judgments は unknown[]（読めない要素を元の形のまま書き戻すため） */
  compareAndSet(
    id: string,
    userId: string,
    guards: CasGuard[],
    next: { judgments: unknown[]; score: number; status: "graded" | "partial" },
  ): Promise<boolean>;
  getAssignment(id: string): Assignment | null;
  getMistakeBank(assignmentId: string): MistakeBank | null;
  judge(input: ReflectionPromptInput): Promise<ReflectionAiOutcome>;
  hasKey: boolean;
  now(): Date;
}

export type ReflectionRefusal =
  | "not_found"
  | "not_latest"
  | "too_old"
  | "running"
  | "row_cap"
  | "daily_cap"
  | "cooldown";

export type ReflectionGradeOutcome =
  | { kind: "done"; result: GradeResult; createdAt: string; reflectionAi: ReflectionAiState }
  | { kind: "refused"; reason: ReflectionRefusal };

const DAY_MS = 86_400_000;

/** 行の judgments を、要素ごとに読む（読めない要素は null） */
interface ParsedRow {
  raw: unknown[];
  parsed: (Judgment | null)[];
  readable: Judgment[];
  broken: boolean;
}

function parseRow(row: ReflectionRow): ParsedRow {
  const raw = Array.isArray(row.judgments) ? (row.judgments as unknown[]) : [];
  const parsed = raw.map(toJudgment);
  return {
    raw,
    parsed,
    readable: parsed.filter((j): j is Judgment => j !== null),
    broken: !Array.isArray(row.judgments) || parsed.some((j) => j === null),
  };
}

/** まだだれも判定していない ai 基準（pending で by が無い）。ai 基準だけが pending になる */
function targetIndexes(p: ParsedRow): number[] {
  const out: number[] = [];
  p.parsed.forEach((j, i) => {
    if (j !== null && j.status === "pending" && j.by === undefined) out.push(i);
  });
  return out;
}

function guardsOf(p: ParsedRow, indexes: number[]): CasGuard[] {
  return indexes.map((i) => {
    const j = p.parsed[i]!;
    return { index: i, criterionId: j.criterionId, prevRev: j.aiRev ?? null };
  });
}

function rowStatus(status: string): GradeResult["status"] {
  return status === "partial" ? "partial" : "graded";
}

function doneFrom(
  judgments: Judgment[],
  score: number,
  status: GradeResult["status"],
  row: ReflectionRow,
  now: Date,
): ReflectionGradeOutcome {
  return {
    kind: "done",
    result: { judgments, score, maxScore: row.maxScore, status },
    createdAt: row.createdAt,
    reflectionAi: reflectionAiState(findReflectionJudgment(judgments), now, row.createdAt),
  };
}

/** 行をそのまま返す（書かない） */
function doneAsIs(row: ReflectionRow, now: Date): ReflectionGradeOutcome {
  return doneFrom(parseRow(row).readable, row.score, rowStatus(row.status), row, now);
}

async function reloadDone(
  deps: ReflectionServiceDeps,
  id: string,
  userId: string,
): Promise<ReflectionGradeOutcome> {
  const row = await deps.loadRow(id, userId);
  if (row === null) return { kind: "refused", reason: "not_found" };
  return doneAsIs(row, deps.now());
}

/**
 * 読めない要素のない行の judgments を書く（点数・状態は計算し直す）。勝てば書いた結果、負ければ null
 */
async function writeJudgments(
  deps: ReflectionServiceDeps,
  row: ReflectionRow,
  guards: CasGuard[],
  judgments: Judgment[],
): Promise<{ judgments: Judgment[]; score: number; status: GradeResult["status"] } | null> {
  const { score, status } = scoreFromJudgments(judgments, row.maxScore);
  const ok = await deps.compareAndSet(row.id, row.userId, guards, { judgments, score, status });
  return ok ? { judgments, score, status } : null;
}

/** AI の rate_limited などを、試行の記録の結果にする */
function failReason(outcome: Extract<ReflectionAiOutcome, { status: "unavailable" }>): AiTry["result"] {
  if (outcome.reason === "rate_limited") {
    return outcome.scope === "day" ? "rate_limited_day" : "rate_limited_minute";
  }
  return outcome.reason;
}

/**
 * 考察の AI 採点の、初回（submit）と再採点（retry）の唯一の入口（設計書 §9.2）。
 * 書き込みはすべて比べて書く（§9.1）。メンターの判定・ルールの判定には触らない。
 */
export async function gradeReflection(
  deps: ReflectionServiceDeps,
  input: { submissionId: string; userId: string; trigger: "submit" | "retry" },
): Promise<ReflectionGradeOutcome> {
  const { submissionId, userId, trigger } = input;
  let row = await deps.loadRow(submissionId, userId);
  if (row === null) return { kind: "refused", reason: "not_found" };

  const now = deps.now();
  if (trigger === "retry") {
    const latest = await deps.latestSubmissionId(userId, row.assignmentId);
    if (latest !== row.id) return { kind: "refused", reason: "not_latest" };
    if (now.getTime() - Date.parse(row.createdAt) > REFLECTION_AI_RETRY_WINDOW_DAYS * DAY_MS) {
      return { kind: "refused", reason: "too_old" };
    }
  }

  // 予約に負けたら、読み直して 1 回だけやり直す（§9.2-6）
  for (let attempt = 0; ; attempt++) {
    const p = parseRow(row);
    const indexes = targetIndexes(p);
    // 3. 対象が無ければ何もしない（冪等）。対象の要素そのものが読めないときもここ
    if (indexes.length === 0) return doneAsIs(row, now);

    const targetIds = indexes.map((i) => p.parsed[i]!.criterionId);
    const first = p.parsed[indexes[0]]!;
    const tries = first.aiTries ?? [];
    const last = tries.length > 0 ? tries[tries.length - 1] : undefined;
    const lastMs = last === undefined ? NaN : Date.parse(last.at);
    const nowMs = now.getTime();

    // 4. 自分が insert で入れた予約か（submit のときだけ）
    const ownReservation =
      trigger === "submit" && first.aiRev === 1 && tries.length === 1 && last?.result === "running";
    if (!ownReservation && last?.result === "running" && nowMs - lastMs <= REFLECTION_AI_STALE_MS) {
      return { kind: "refused", reason: "running" };
    }

    // (a) 読めない要素のある行は AI を呼ばず、対象に guarded を残してメンターに回す
    if (p.broken) return guardBrokenRow(deps, row, p, indexes, ownReservation, now);

    let guards = guardsOf(p, indexes);
    let judgments = p.readable;
    if (!ownReservation) {
      // 5. 上限
      if (countedTries(tries) >= REFLECTION_AI_MAX_TRIES_PER_SUBMISSION) return { kind: "refused", reason: "row_cap" };
      if (last?.result === "rate_limited_minute" && nowMs - lastMs < REFLECTION_AI_MINUTE_COOLDOWN_MS) {
        return { kind: "refused", reason: "cooldown" };
      }
      const today = todayInTokyo(now);
      if (last?.result === "rate_limited_day" && last.on === today) return { kind: "refused", reason: "daily_cap" };
      if (!deps.hasKey) {
        const w = await writeJudgments(deps, row, guards, withAiTry(judgments, targetIds, makeTry(now, "no_key")));
        if (w === null) return reloadDone(deps, submissionId, userId);
        return doneFrom(w.judgments, w.score, w.status, row, now);
      }
      const counts = await deps.countReflectionAiToday(userId, today);
      if (counts.mine >= REFLECTION_AI_DAILY_LIMIT_PER_USER || counts.all >= REFLECTION_AI_DAILY_LIMIT_ALL) {
        await writeJudgments(deps, row, guards, withAiTry(judgments, targetIds, makeTry(now, "daily_cap")));
        return { kind: "refused", reason: "daily_cap" };
      }

      // 6. 予約（running は必ず足す。古い running は数えた 1 回として残る）
      const reserved = await writeJudgments(deps, row, guards, withAiTry(judgments, targetIds, makeTry(now, "running")));
      if (reserved === null) {
        if (attempt >= 1) return { kind: "refused", reason: "running" };
        const again = await deps.loadRow(submissionId, userId);
        if (again === null) return { kind: "refused", reason: "not_found" };
        row = again;
        continue;
      }
      judgments = reserved.judgments;
      guards = guards.map((g) => ({ ...g, prevRev: (g.prevRev ?? 0) + 1 }));
    }

    // 6'. 予約のあとにもう一度数える（同時押しで上限を超えないように。§8.2）
    const backedOff = await recheckDailyCap(deps, row, judgments, targetIds, guards, now);
    if (backedOff !== null) {
      if (backedOff.kind === "lost") return reloadDone(deps, submissionId, userId);
      if (trigger === "retry") return { kind: "refused", reason: "daily_cap" };
      return doneFrom(backedOff.judgments, backedOff.score, backedOff.status, row, now);
    }

    return judgeAndWrite(deps, row, judgments, targetIds, guards);
  }
}

/**
 * 予約がある状態で今日の数えた試行を数え直す。数えは自分の予約を含むので、上限を「超えた」ときだけ下がる。
 * 下がるときは予約を daily_cap（数えない）に置きかえて比べて書く。下がらなければ null。
 * 同時の 2 つが両方下がることはある（安全な側）。数え直しが投げたら、前の確かめは通っているので AI を呼ぶ
 */
async function recheckDailyCap(
  deps: ReflectionServiceDeps,
  row: ReflectionRow,
  judgments: Judgment[],
  targetIds: string[],
  guards: CasGuard[],
  now: Date,
): Promise<
  | { kind: "written"; judgments: Judgment[]; score: number; status: GradeResult["status"] }
  | { kind: "lost" }
  | null
> {
  let counts: { mine: number; all: number };
  try {
    counts = await deps.countReflectionAiToday(row.userId, todayInTokyo(now));
  } catch (e) {
    console.error(`考察の AI 採点で、予約のあとの数え直しに失敗: ${(e as Error).message}`);
    return null;
  }
  if (counts.mine <= REFLECTION_AI_DAILY_LIMIT_PER_USER && counts.all <= REFLECTION_AI_DAILY_LIMIT_ALL) return null;
  const w = await writeJudgments(deps, row, guards, withAiCancel(judgments, targetIds, makeTry(now, "daily_cap")));
  return w === null ? { kind: "lost" } : { kind: "written", ...w };
}

/** (a) 読めない要素のある行: 読める対象に guarded を残し、読めない要素は元の値のまま同じ位置に書き戻す */
async function guardBrokenRow(
  deps: ReflectionServiceDeps,
  row: ReflectionRow,
  p: ParsedRow,
  indexes: number[],
  ownReservation: boolean,
  now: Date,
): Promise<ReflectionGradeOutcome> {
  const first = p.parsed[indexes[0]]!;
  // 1 行に 1 回だけ。もう guarded ならメンターを待つ（押しても何も起きないボタンを作らない）
  if (first.aiTries?.at(-1)?.result === "guarded") return doneAsIs(row, now);

  const targetIds = indexes.map((i) => p.parsed[i]!.criterionId);
  const targets = indexes.map((i) => p.parsed[i]!);
  const tried = makeTry(now, "guarded");
  const updated = ownReservation ? withAiResult(targets, targetIds, tried) : withAiTry(targets, targetIds, tried);
  const next = [...p.raw];
  indexes.forEach((idx, k) => {
    next[idx] = updated[k];
  });
  const status = rowStatus(row.status);
  const ok = await deps.compareAndSet(row.id, row.userId, guardsOf(p, indexes), {
    judgments: next,
    score: row.score,
    status,
  });
  if (!ok) return reloadDone(deps, row.id, row.userId);
  const readable = next.map(toJudgment).filter((j): j is Judgment => j !== null);
  return doneFrom(readable, row.score, status, row, now);
}

/** 7〜9. 課題を読み、AI を呼び、予約の結果を書く。書き込みに負けたら AI の結果を捨てて読み直した行を返す */
async function judgeAndWrite(
  deps: ReflectionServiceDeps,
  row: ReflectionRow,
  judgments: Judgment[],
  targetIds: string[],
  guards: CasGuard[],
): Promise<ReflectionGradeOutcome> {
  const next = await decideResult(deps, row, judgments, targetIds);
  const w = await writeJudgments(deps, row, guards, next);
  if (w === null) return reloadDone(deps, row.id, row.userId);
  return doneFrom(w.judgments, w.score, w.status, row, deps.now());
}

async function decideResult(
  deps: ReflectionServiceDeps,
  row: ReflectionRow,
  judgments: Judgment[],
  targetIds: string[],
): Promise<Judgment[]> {
  // (b) 課題が無い・考察の基準の id が課題に無い → guarded。content_version が違っても id があれば採点する
  const assignment = deps.getAssignment(row.assignmentId);
  const aiIds = new Set(assignment?.criteria.filter((c) => c.check.type === "ai").map((c) => c.id) ?? []);
  if (assignment === null || targetIds.some((id) => !aiIds.has(id))) {
    return withAiResult(judgments, targetIds, makeTry(deps.now(), "guarded"));
  }

  const bank = deps.getMistakeBank(row.assignmentId);
  const input = buildReflectionInput(
    assignment,
    { html: row.html, css: row.css, js: row.js, reflection: row.reflection, judgments },
    bank,
  );
  // (c) 印を消す前の生の文字列で調べる
  const guardHit = [row.reflection, row.html, row.css, row.js].some(looksLikeInstruction);

  let outcome: ReflectionAiOutcome;
  try {
    outcome = await deps.judge(input);
  } catch (e) {
    console.error(`考察の AI 採点で例外: ${(e as Error).message}`);
    outcome = { status: "unavailable", reason: "error", model: "" };
  }
  const at = deps.now();
  if (outcome.status !== "ok") {
    return withAiResult(judgments, targetIds, makeTry(at, failReason(outcome)));
  }

  // (e) 候補の explain を note に。fits: false で候補が無ければ未知の間違い
  const explainOf = new Map(input.candidates.map((c) => [c.id, c.explain]));
  const targets = new Set(targetIds);
  const adopted: AiVerdict[] = [];
  for (const v of outcome.verdicts) {
    if (!targets.has(v.criterionId)) continue;
    // guard に当たった ✓ は採用しない（✗ はそのまま採用する）
    if (v.fits && guardHit) continue;
    const explain = v.mistakeId !== null ? explainOf.get(v.mistakeId) : undefined;
    adopted.push({
      criterionId: v.criterionId,
      status: v.fits ? "ok" : "violated",
      note: explain ?? v.note,
      mistakeId: v.mistakeId,
      unknown: !v.fits && v.mistakeId === null,
      noteReplaced: explain === undefined && v.noteReplaced,
    });
  }
  const applied = applyAiJudgments(judgments, row.maxScore, adopted, makeTry(at, "ok"), outcome.model).judgments;
  // guard に当たった ✓ と、AI の判定が無かった対象は guarded にしてメンターに回す
  const decided = new Set(adopted.map((v) => v.criterionId));
  const rest = targetIds.filter((id) => !decided.has(id));
  return rest.length > 0 ? withAiResult(applied, rest, makeTry(at, "guarded")) : applied;
}
