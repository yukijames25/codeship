import { HINT_QUESTION_MAX } from "@/config/limits";
import { getUserIdOrNull } from "@/lib/auth";
import { askHint, type AskHintInput, type AskHintResult } from "@/lib/hint/ask";
import { BAD_REQUEST, QUESTION_TOO_LONG, SEND_FAILED, SESSION_EXPIRED } from "@/lib/hint/messages";
import { isCrossOrigin } from "@/lib/same-origin";

// AI ヒント相談（POST, JSON）。Server Action にしないのは、Server Action は画面ごとに 1 つずつ順に送られ、
// 最長 60 秒の相談が自動保存・版の保存・公開・ログアウトを待たせてしまうため。中身の確かめ（ログイン・開発期・
// プロジェクト・回数・会話の持ち主）はすべて askHint（lib/hint/ask.ts）が行う。

// ログイン中のユーザーごとの処理なので、キャッシュしない
export const dynamic = "force-dynamic";
// AI は作り直しも含めて全体で約 45 秒で打ち切る（HINT_TOTAL_BUDGET_MS）。残りを DB の読み書きに使う
export const maxDuration = 60;

/** 本文の上限（文字数）。質問 1,000 文字と、開いているファイルの名前・会話の id が入れば足りる */
const MAX_BODY_CHARS = 20_000;

type RouteStatus = 200 | 400 | 401 | 403 | 500;

function json(status: RouteStatus, body: AskHintResult): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

const bad = () => json(400, { ok: false, message: BAD_REQUEST });

/**
 * 本文の形を確かめる。question は文字列、openPath・conversationId・phase は文字列か null（無くてもよい）。
 * phase（企画などの相談）は、文字列のときだけ渡す（どのフェーズで相談できるかは askHint が確かめる）。
 */
function parseInput(raw: unknown): AskHintInput | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const optional = (v: unknown) => v === undefined || v === null || typeof v === "string";
  if (typeof r.question !== "string" || !optional(r.openPath) || !optional(r.conversationId) || !optional(r.phase)) {
    return null;
  }
  return {
    question: r.question,
    openPath: typeof r.openPath === "string" ? r.openPath : null,
    conversationId: typeof r.conversationId === "string" ? r.conversationId : null,
    ...(typeof r.phase === "string" ? { phase: r.phase } : {}),
  };
}

/** 相談を 1 つ送り、AI のヒントを返す。結果の形は askHint と同じ（ok: false も 200 で返す。形の誤りは 400） */
export async function POST(request: Request): Promise<Response> {
  try {
    if (isCrossOrigin(request)) return json(403, { ok: false, message: BAD_REQUEST });
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("application/json")) return bad();

    const userId = await getUserIdOrNull();
    if (!userId) return json(401, { ok: false, message: SESSION_EXPIRED });

    const declaredLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_CHARS * 4) return bad();
    const text = await request.text();
    if (text.length > MAX_BODY_CHARS) return bad();
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return bad();
    }
    const input = parseInput(raw);
    if (!input) return bad();
    if (Array.from(input.question.trim()).length > HINT_QUESTION_MAX) {
      return json(400, { ok: false, message: QUESTION_TOO_LONG });
    }

    return json(200, await askHint(input));
  } catch (e) {
    // 中身はサーバーのログにだけ出す
    console.error("POST /api/hint failed", e);
    return json(500, { ok: false, message: SEND_FAILED });
  }
}
