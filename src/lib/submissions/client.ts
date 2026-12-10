import type { GradeResult } from "@/lib/grading/grade";
import type { ReflectionAiState } from "@/lib/grading/reflection-state";
import type { SubmissionRequest } from "./request";

export interface SubmittedResult {
  id: string;
  createdAt: string;
  result: GradeResult;
  /** 考察の AI の状態（古いサーバーの返事には無い） */
  reflectionAi?: ReflectionAiState;
}

export type PostSubmissionOutcome = { ok: true; submission: SubmittedResult } | { ok: false; message: string };

export const NETWORK_ERROR_MESSAGE = "提出できませんでした。通信状態を確かめてもう一度試してください";
export const SESSION_EXPIRED_MESSAGE = "ログインが切れました。もう一度ログインしてください";

/** 最後に着いた URL がログイン画面か（ログイン切れでリダイレクトされた） */
function landedOnLogin(res: Response): boolean {
  if (!res.url) return false;
  try {
    return new URL(res.url, "http://localhost").pathname.endsWith("/login");
  } catch {
    return false;
  }
}

/** ブラウザから提出 API を呼ぶ。例外にせず、画面に出すメッセージを返す。 */
export async function postSubmission(
  body: SubmissionRequest,
  fetchFn: typeof fetch = fetch,
): Promise<PostSubmissionOutcome> {
  let res: Response;
  try {
    res = await fetchFn("/api/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    return { ok: false, message: NETWORK_ERROR_MESSAGE };
  }
  const failed = (): PostSubmissionOutcome => ({
    ok: false,
    message: landedOnLogin(res) ? SESSION_EXPIRED_MESSAGE : NETWORK_ERROR_MESSAGE,
  });
  if (res.redirected) return failed();
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return failed();
  }
  const obj = (data ?? {}) as Record<string, unknown>;
  if (res.status === 201 && typeof obj.id === "string" && typeof obj.createdAt === "string" && obj.result) {
    const submission: SubmittedResult = { id: obj.id, createdAt: obj.createdAt, result: obj.result as GradeResult };
    if (isReflectionAiState(obj.reflectionAi)) submission.reflectionAi = obj.reflectionAi;
    return { ok: true, submission };
  }
  return { ok: false, message: typeof obj.message === "string" ? obj.message : NETWORK_ERROR_MESSAGE };
}

function isReflectionAiState(v: unknown): v is ReflectionAiState {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return typeof o.kind === "string" && typeof o.canRetry === "boolean";
}

export type ReflectionRetryOutcome =
  | { ok: true; result: GradeResult; reflectionAi: ReflectionAiState }
  | { ok: false; message: string };

/** ブラウザから考察の再採点の API を呼ぶ。例外にせず、画面に出すメッセージを返す。 */
export async function postReflectionRetry(
  submissionId: string,
  fetchFn: typeof fetch = fetch,
): Promise<ReflectionRetryOutcome> {
  let res: Response;
  try {
    res = await fetchFn(`/api/submissions/${encodeURIComponent(submissionId)}/reflection`, {
      method: "POST",
      cache: "no-store",
    });
  } catch {
    return { ok: false, message: NETWORK_ERROR_MESSAGE };
  }
  const failed = (): ReflectionRetryOutcome => ({
    ok: false,
    message: landedOnLogin(res) ? SESSION_EXPIRED_MESSAGE : NETWORK_ERROR_MESSAGE,
  });
  if (res.redirected) return failed();
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return failed();
  }
  const obj = (data ?? {}) as Record<string, unknown>;
  if (res.status === 200 && obj.result && isReflectionAiState(obj.reflectionAi)) {
    return { ok: true, result: obj.result as GradeResult, reflectionAi: obj.reflectionAi };
  }
  return { ok: false, message: typeof obj.message === "string" ? obj.message : NETWORK_ERROR_MESSAGE };
}
