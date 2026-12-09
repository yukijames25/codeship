"use server";

import { getUserRoleOrNull } from "@/lib/auth";
import { aiCheckMessage, checkAiConnection } from "@/lib/review/check";

export type AiCheckResult = { ok: boolean; message: string };

const SESSION_EXPIRED = "ログインが切れました。もう一度ログインしてください";
const NOT_MENTOR = "この操作はメンターだけができます";

/** AI（Groq）の接続を確かめる。メンターだけ。ボタンを押したときだけ呼ばれる。 */
export async function checkAi(): Promise<AiCheckResult> {
  const me = await getUserRoleOrNull().catch(() => null);
  if (!me) return { ok: false, message: SESSION_EXPIRED };
  if (me.role !== "mentor") return { ok: false, message: NOT_MENTOR };
  const outcome = await checkAiConnection();
  if (outcome.kind !== "ok") console.error("AI check failed", outcome);
  const { text, ok } = aiCheckMessage(outcome);
  return { ok, message: text };
}
