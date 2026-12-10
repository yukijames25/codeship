import { DAILY_SUBMISSION_LIMIT } from "@/config/limits";
import type { Assignment } from "@/lib/content/schema";
import { todayInTokyo } from "@/lib/dates";
import { gradeSubmission, scoreFromJudgments, type GradeResult, type Judgment } from "@/lib/grading/grade";
import {
  decideReflectionAtSubmit,
  type PreviousSubmission,
  type SubmitDecision,
} from "@/lib/grading/reflection-plan";
import type { ReflectionGradeOutcome } from "@/lib/grading/reflection-service";
import { findReflectionJudgment, reflectionAiState, type ReflectionAiState } from "@/lib/grading/reflection-state";
import type { RunResult } from "@/lib/runner/srcdoc";
import { BAD_REQUEST_MESSAGE, LIMIT_MESSAGE, NOT_FOUND_MESSAGE } from "./messages";
import { submissionRequestSchema } from "./request";

/** public.submissions に入れる行（列名どおり） */
export interface NewSubmissionRow {
  user_id: string;
  assignment_id: string;
  content_version: string;
  html: string;
  css: string;
  js: string;
  reflection: string;
  run_result: RunResult;
  judgments: Judgment[];
  score: number;
  max_score: number;
  status: GradeResult["status"];
}

export interface SubmissionDeps {
  getAssignment(id: string): Assignment | null;
  /** userId の、日本時間で todayTokyo（YYYY-MM-DD）の日の提出数 */
  countTodaysSubmissions(userId: string, todayTokyo: string): Promise<number>;
  insertSubmission(row: NewSubmissionRow): Promise<{ id: string; createdAt: string }>;
  now(): Date;
  /** 同じ人・同じ課題の、いちばん新しい提出（insert の前に呼ぶ＝今回の提出は含まない）。無ければ null */
  findLatestSubmission?(userId: string, assignmentId: string): Promise<PreviousSubmission | null>;
  /** 今日（日本時間）数える考察の AI の試行の回数。mine＝この人、all＝全員（設計書 §8.2） */
  countReflectionAiToday?(userId: string, todayTokyo: string): Promise<{ mine: number; all: number }>;
  /** 保存した行の考察を AI で採点する（設計書 §9）。insert のあとに呼ぶ */
  gradeReflection?(input: { submissionId: string; userId: string; trigger: "submit" }): Promise<ReflectionGradeOutcome>;
  /** AI のキーがあるか（handle は env を読まない） */
  hasAiKey?(): boolean;
}

export type SubmissionResponse =
  | {
      status: 201;
      body: { id: string; createdAt: string; result: GradeResult; reflectionAi: ReflectionAiState };
    }
  | { status: 400 | 404 | 429; body: { message: string } };

function hasKeySafely(deps: SubmissionDeps): boolean {
  try {
    return deps.hasAiKey?.() ?? false;
  } catch (e) {
    console.error("AI のキーの有無を確かめられませんでした", e);
    return false;
  }
}

/**
 * 提出のとき、考察の ai 基準をどう扱うかを決める（設計書 §4.2・§8.3）。
 * insert の前の読み取りが投げても提出は止めない（考察は pending のまま。AI を呼ばない）。
 */
async function decideReflection(
  deps: SubmissionDeps,
  userId: string,
  assignment: Assignment,
  reflection: string,
  judgments: Judgment[],
  now: Date,
): Promise<SubmitDecision> {
  const aiCriterionIds = assignment.criteria.filter((c) => c.check.type === "ai").map((c) => c.id);
  if (aiCriterionIds.length === 0) return { kind: "leave", judgments };

  let previous: PreviousSubmission | null = null;
  if (reflection.trim() !== "" && deps.findLatestSubmission) {
    try {
      previous = await deps.findLatestSubmission(userId, assignment.id);
    } catch (e) {
      // 前の提出が分からないので、写すかも決められない。考察は pending のまま保存する
      console.error("直前の提出を読めませんでした（考察は暫定のまま保存します）", e);
      return { kind: "leave", judgments };
    }
  }

  const canGrade = Boolean(deps.gradeReflection && deps.hasAiKey && deps.countReflectionAiToday);
  const base = {
    judgments,
    aiCriterionIds,
    reflection,
    contentVersion: assignment.contentVersion,
    previous,
    canGrade,
    hasKey: canGrade ? hasKeySafely(deps) : false,
    now,
  };
  const first = decideReflectionAtSubmit(base);
  if (first.kind !== "needs_counts") return first;

  let counts: { mine: number; all: number } | null = null;
  try {
    counts = await deps.countReflectionAiToday!(userId, todayInTokyo(now));
  } catch (e) {
    console.error("考察の AI 採点の回数を数えられませんでした（考察は暫定のまま保存します）", e);
    counts = null;
  }
  return decideReflectionAtSubmit({ ...base, counts });
}

/**
 * 提出を検証・採点して保存する。userId は必ず呼び出し側（セッション）の値を使い、本文の値は使わない。
 * 考察の AI 採点の失敗では提出を止めない（いつも 201。考察は暫定のまま）。
 * 予期しない失敗（DB など）は例外のまま投げる（呼び出し側で 500 にする）。
 */
export async function handleSubmission(
  deps: SubmissionDeps,
  userId: string,
  raw: unknown,
): Promise<SubmissionResponse> {
  const parsed = submissionRequestSchema.safeParse(raw);
  if (!parsed.success) return { status: 400, body: { message: BAD_REQUEST_MESSAGE } };
  const req = parsed.data;

  const assignment = deps.getAssignment(req.assignmentId);
  if (!assignment) return { status: 404, body: { message: NOT_FOUND_MESSAGE } };

  const now = deps.now();
  const count = await deps.countTodaysSubmissions(userId, todayInTokyo(now));
  if (count >= DAILY_SUBMISSION_LIMIT) return { status: 429, body: { message: LIMIT_MESSAGE } };

  const graded = gradeSubmission(assignment, {
    html: req.html,
    css: req.css,
    js: req.js,
    reflection: req.reflection,
    run: req.run,
  });

  const decision = await decideReflection(deps, userId, assignment, req.reflection, graded.judgments, now);
  const result: GradeResult = {
    judgments: decision.judgments,
    maxScore: graded.maxScore,
    ...scoreFromJudgments(decision.judgments, graded.maxScore),
  };

  // 予約（running・aiRev 1）は insert に含める（設計書 §9）
  const { id, createdAt } = await deps.insertSubmission({
    user_id: userId,
    assignment_id: assignment.id,
    content_version: assignment.contentVersion,
    html: req.html,
    css: req.css,
    js: req.js,
    reflection: req.reflection,
    run_result: req.run,
    judgments: result.judgments,
    score: result.score,
    max_score: result.maxScore,
    status: result.status,
  });

  if (decision.kind === "reserve" && deps.gradeReflection) {
    try {
      const outcome = await deps.gradeReflection({ submissionId: id, userId, trigger: "submit" });
      if (outcome.kind === "done") {
        return {
          status: 201,
          body: { id, createdAt, result: outcome.result, reflectionAi: outcome.reflectionAi },
        };
      }
      console.error(`考察の AI 採点を断られました: ${outcome.reason}`);
    } catch (e) {
      // 提出はもう保存してある。考察は暫定のまま返す
      console.error("考察の AI 採点で例外（提出は保存済み）", e);
    }
  }

  const reflectionAi = reflectionAiState(findReflectionJudgment(result.judgments), deps.now(), createdAt);
  return { status: 201, body: { id, createdAt, result, reflectionAi } };
}
