import { getUserIdOrNull } from "@/lib/auth";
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

/** 本文の上限（文字数・バイト数）。正しい提出はこれよりずっと小さい */
const MAX_BODY_CHARS = 4_000_000;

type RouteStatus = 201 | 400 | 401 | 403 | 404 | 415 | 429 | 500;

function json(status: RouteStatus, body: unknown): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Origin があるなら、その host が x-forwarded-host（先頭の値）か Host と同じでなければならない
 * （CSRF の多重防御。プロキシやカスタムドメインで Host が変わっても誤って拒否しないよう、Server Actions と同じく両方を見る）
 */
function isCrossOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return true; // "null" など
  }
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = request.headers.get("host") ?? new URL(request.url).host;
  return originHost !== forwardedHost && originHost !== host;
}

/** 提出（採点して保存）。user_id はセッションの値だけを使い、本文の値は使わない。 */
export async function POST(request: Request): Promise<Response> {
  try {
    if (isCrossOrigin(request)) return json(403, { message: FORBIDDEN_MESSAGE });
    // フォームからの送信（text/plain など）を受け付けない
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("application/json")) {
      return json(415, { message: UNSUPPORTED_MEDIA_TYPE_MESSAGE });
    }

    const userId = await getUserIdOrNull();
    if (!userId) return json(401, { message: UNAUTHORIZED_MESSAGE });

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
    return json(500, { message: SERVER_ERROR_MESSAGE });
  }
}
