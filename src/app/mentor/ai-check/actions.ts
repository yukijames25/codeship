"use server";

import { getMentorAccess, MFA_PENDING_MESSAGE } from "@/lib/auth";
import { aiCheckMessage, checkAiConnection, checkHintModelConnection } from "@/lib/review/check";

export type AiCheckResult = { ok: boolean; message: string };

const SESSION_EXPIRED = "ログインが切れました。もう一度ログインしてください";
const NOT_MENTOR = "この操作はメンターだけができます";

/**
 * AI（Groq）の接続を確かめる。メンターだけ。ボタンを押したときだけ呼ばれる。
 * AI_HINT_MODEL でヒントだけ別のモデルにしているときは、そのモデルも確かめて 2 行で返す。
 */
export async function checkAi(): Promise<AiCheckResult> {
  // 二段階認証まで確かめてから先へ進む（service role・AI はこのあと）
  const access = await getMentorAccess();
  if (access === "signed_out") return { ok: false, message: SESSION_EXPIRED };
  if (access === "not_mentor") return { ok: false, message: NOT_MENTOR };
  if (access !== "ok") return { ok: false, message: MFA_PENDING_MESSAGE };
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
