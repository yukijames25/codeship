"use server";

import { getUserRoleOrNull } from "@/lib/auth";
import { aiCheckMessage, checkAiConnection, checkHintModelConnection } from "@/lib/review/check";

export type AiCheckResult = { ok: boolean; message: string };

const SESSION_EXPIRED = "ログインが切れました。もう一度ログインしてください";
const NOT_MENTOR = "この操作はメンターだけができます";

/**
 * AI（Groq）の接続を確かめる。メンターだけ。ボタンを押したときだけ呼ばれる。
 * AI_HINT_MODEL でヒントだけ別のモデルにしているときは、そのモデルも確かめて 2 行で返す。
 */
export async function checkAi(): Promise<AiCheckResult> {
  const me = await getUserRoleOrNull().catch(() => null);
  if (!me) return { ok: false, message: SESSION_EXPIRED };
  if (me.role !== "mentor") return { ok: false, message: NOT_MENTOR };
  const [review, hint] = await Promise.all([checkAiConnection(), checkHintModelConnection()]);
  if (review.kind !== "ok") console.error("AI check failed", review);
  const reviewMsg = aiCheckMessage(review);
  // ヒントを別のモデルにしていなければ、これまでどおり 1 行だけ
  if (!hint) return { ok: reviewMsg.ok, message: reviewMsg.text };
  if (hint.kind !== "ok") console.error("AI check (hint model) failed", hint);
  const hintMsg = aiCheckMessage(hint);
  return {
    ok: reviewMsg.ok && hintMsg.ok,
    message: `レビュー: ${reviewMsg.text}\nヒント: ${hintMsg.text}`,
  };
}
