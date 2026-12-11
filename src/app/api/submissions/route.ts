import { getUserIdOrNull } from "@/lib/auth";
import { errorDetail, logError } from "@/lib/error-log";
import { isCrossOrigin } from "@/lib/same-origin";
import { handleSubmission } from "@/lib/submissions/handle";
import {
  BAD_REQUEST_MESSAGE,
  FORBIDDEN_MESSAGE,
  SERVER_ERROR_MESSAGE,
  UNAUTHORIZED_MESSAGE,
  UNSUPPORTED_MEDIA_TYPE_MESSAGE,
} from "@/lib/submissions/messages";
import { createSubmissionDeps } from "@/lib/submissions/supabase-deps";

// ログイン中のユーザーごとの処理なので、キャッシュしない
export const dynamic = "force-dynamic";
// 提出のときに考察の AI 採点を待つ（1 回の採点の予算は 20 秒）。既定の時間で切れないようにする
export const maxDuration = 60;

/** 本文の上限（文字数・バイト数）。正しい提出はこれよりずっと小さい */
const MAX_BODY_CHARS = 4_000_000;

type RouteStatus = 201 | 400 | 401 | 403 | 404 | 415 | 429 | 500;

function json(status: RouteStatus, body: unknown): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** 提出（採点して保存）。user_id はセッションの値だけを使い、本文の値は使わない。 */
export async function POST(request: Request): Promise<Response> {
  // 500 のときに、誰の失敗かを記録するために持つ
  let who: string | null = null;
  try {
    if (isCrossOrigin(request)) return json(403, { message: FORBIDDEN_MESSAGE });
    // フォームからの送信（text/plain など）を受け付けない
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("application/json")) {
      return json(415, { message: UNSUPPORTED_MEDIA_TYPE_MESSAGE });
    }

    const userId = await getUserIdOrNull();
    if (!userId) return json(401, { message: UNAUTHORIZED_MESSAGE });
    who = userId;

    const declaredLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_CHARS) {
      return json(400, { message: BAD_REQUEST_MESSAGE });
    }
    const text = await request.text();
    if (text.length > MAX_BODY_CHARS) return json(400, { message: BAD_REQUEST_MESSAGE });

    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return json(400, { message: BAD_REQUEST_MESSAGE });
    }

    const res = await handleSubmission(createSubmissionDeps(), userId, raw);
    return json(res.status, res.body);
  } catch (e) {
    // 中身はサーバーのログにだけ出す
    console.error("POST /api/submissions failed", e);
    // メンターが「なぜ提出できなかったか」をあとで調べられるように、理由だけを残す（提出のコードは入れない）
    await logError(who, "submission", errorDetail(e));
    return json(500, { message: SERVER_ERROR_MESSAGE });
  }
}
