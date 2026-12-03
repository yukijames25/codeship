import { DAILY_SUBMISSION_LIMIT } from "@/config/limits";
import type { Assignment } from "@/lib/content/schema";
import { todayInTokyo } from "@/lib/dates";
import { gradeSubmission, type GradeResult, type Judgment } from "@/lib/grading/grade";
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
}

export type SubmissionResponse =
  | { status: 201; body: { id: string; createdAt: string; result: GradeResult } }
  | { status: 400 | 404 | 429; body: { message: string } };

/**
 * 提出を検証・採点して保存する。userId は必ず呼び出し側（セッション）の値を使い、本文の値は使わない。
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

  const count = await deps.countTodaysSubmissions(userId, todayInTokyo(deps.now()));
  if (count >= DAILY_SUBMISSION_LIMIT) return { status: 429, body: { message: LIMIT_MESSAGE } };

  const result = gradeSubmission(assignment, {
    html: req.html,
    css: req.css,
    js: req.js,
    reflection: req.reflection,
    run: req.run,
  });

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

  return { status: 201, body: { id, createdAt, result } };
}
