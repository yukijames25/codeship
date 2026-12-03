import type { GradeResult } from "@/lib/grading/grade";
import type { SubmissionRequest } from "./request";

export interface SubmittedResult {
  id: string;
  createdAt: string;
  result: GradeResult;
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
    return { ok: true, submission: { id: obj.id, createdAt: obj.createdAt, result: obj.result as GradeResult } };
  }
  return { ok: false, message: typeof obj.message === "string" ? obj.message : NETWORK_ERROR_MESSAGE };
}
