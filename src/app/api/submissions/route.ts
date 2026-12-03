import { getUserIdOrNull } from "@/lib/auth";
import { handleSubmission } from "@/lib/submissions/handle";
import {
  BAD_REQUEST_MESSAGE,
  SERVER_ERROR_MESSAGE,
  UNAUTHORIZED_MESSAGE,
} from "@/lib/submissions/messages";
import { createSubmissionDeps } from "@/lib/submissions/supabase-deps";

// ログイン中のユーザーごとの処理なので、キャッシュしない
export const dynamic = "force-dynamic";

function json(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** 提出（採点して保存）。user_id はセッションの値だけを使い、本文の値は使わない。 */
export async function POST(request: Request): Promise<Response> {
  try {
    const userId = await getUserIdOrNull();
    if (!userId) return json(401, { message: UNAUTHORIZED_MESSAGE });

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return json(400, { message: BAD_REQUEST_MESSAGE });
    }

    const res = await handleSubmission(createSubmissionDeps(), userId, raw);
    return json(res.status, res.body);
  } catch (e) {
    // 中身はサーバーのログにだけ出す
    console.error("POST /api/submissions failed", e);
    return json(500, { message: SERVER_ERROR_MESSAGE });
  }
}
