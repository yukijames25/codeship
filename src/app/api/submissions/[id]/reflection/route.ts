import { getUserIdOrNull } from "@/lib/auth";
import type { GradeResult } from "@/lib/grading/grade";
import { gradeReflection, type ReflectionRefusal } from "@/lib/grading/reflection-service";
import type { ReflectionAiState } from "@/lib/grading/reflection-state";
import { createReflectionServiceDeps } from "@/lib/grading/reflection-store";
import { isUuid } from "@/lib/mentor";
import { isCrossOrigin } from "@/lib/same-origin";
import { FORBIDDEN_MESSAGE, SERVER_ERROR_MESSAGE, UNAUTHORIZED_MESSAGE } from "@/lib/submissions/messages";

// ログイン中のユーザーごとの処理なので、キャッシュしない
export const dynamic = "force-dynamic";
// AI の採点（上限 20 秒）と DB の読み書きが入るので、余裕をもって 60 秒
export const maxDuration = 60;

/** 再採点の API の本文（src/lib/submissions/client.ts が読む） */
export type ReflectionRetryResponse =
  | { result: GradeResult; reflectionAi: ReflectionAiState }
  // reason は断ったときだけ（画面はこれでボタンを止める）
  | { message: string; reason?: ReflectionRefusal };

type RouteStatus = 200 | 401 | 403 | 404 | 409 | 429 | 500;

const NOT_FOUND: { status: RouteStatus; message: string } = {
  status: 404,
  message: "この提出が見つかりませんでした。ページを読みこみ直してください",
};

/** 断られた理由ごとの HTTP と文（設計書 §4.3） */
const REFUSALS: Record<ReflectionRefusal, { status: RouteStatus; message: string }> = {
  not_found: NOT_FOUND,
  not_latest: { status: 409, message: "このあとに新しい提出があります。いちばん新しい提出で押してください" },
  too_old: { status: 409, message: "前の提出なので、考察はメンターが読んで判定します" },
  running: { status: 409, message: "いま採点しています。少し待ってから、ページを読みこみ直してください" },
  row_cap: {
    status: 429,
    message: "この提出の考察は、自動の採点を 3 回ためしました。メンターが読んで判定します",
  },
  daily_cap: {
    status: 429,
    message: "今日は考察の自動の採点ができません。明日もう一度押すか、メンターが読むのを待ってください",
  },
  cooldown: { status: 429, message: "AI が混んでいます。1 分ほど待ってから押してください" },
};

function json(status: RouteStatus, body: ReflectionRetryResponse): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** 考察をもう一度採点する。user_id はセッションの値だけを使う */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    if (isCrossOrigin(req)) return json(403, { message: FORBIDDEN_MESSAGE });
    const userId = await getUserIdOrNull();
    if (!userId) return json(401, { message: UNAUTHORIZED_MESSAGE });

    const { id } = await ctx.params;
    // 形のちがう id を DB に渡すと 500 になるので、ここで 404 にする
    if (!isUuid(id)) return json(NOT_FOUND.status, { message: NOT_FOUND.message, reason: "not_found" });

    const outcome = await gradeReflection(createReflectionServiceDeps(), {
      submissionId: id,
      userId,
      trigger: "retry",
    });
    if (outcome.kind === "done") {
      return json(200, { result: outcome.result, reflectionAi: outcome.reflectionAi });
    }
    const refusal = REFUSALS[outcome.reason];
    return json(refusal.status, { message: refusal.message, reason: outcome.reason });
  } catch (e) {
    // 中身はサーバーのログにだけ出す
    console.error("POST /api/submissions/[id]/reflection failed", e);
    return json(500, { message: SERVER_ERROR_MESSAGE });
  }
}
