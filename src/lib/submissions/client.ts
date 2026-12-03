import type { GradeResult } from "@/lib/grading/grade";
import type { SubmissionRequest } from "./request";

export interface SubmittedResult {
  id: string;
  createdAt: string;
  result: GradeResult;
}

export type PostSubmissionOutcome = { ok: true; submission: SubmittedResult } | { ok: false; message: string };

export const NETWORK_ERROR_MESSAGE = "提出できませんでした。通信状態を確かめてもう一度試してください";

/** ブラウザから提出 API を呼ぶ。例外にせず、画面に出すメッセージを返す。 */
export async function postSubmission(
  body: SubmissionRequest,
  fetchFn: typeof fetch = fetch,
): Promise<PostSubmissionOutcome> {
  let res: Response;
  let data: unknown;
  try {
    res = await fetchFn("/api/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    data = await res.json();
  } catch {
    return { ok: false, message: NETWORK_ERROR_MESSAGE };
  }
  const obj = (data ?? {}) as Record<string, unknown>;
  if (res.status === 201 && typeof obj.id === "string" && typeof obj.createdAt === "string" && obj.result) {
    return { ok: true, submission: { id: obj.id, createdAt: obj.createdAt, result: obj.result as GradeResult } };
  }
  return { ok: false, message: typeof obj.message === "string" ? obj.message : NETWORK_ERROR_MESSAGE };
}
