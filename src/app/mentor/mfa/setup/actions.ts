"use server";

import { redirect } from "next/navigation";
import { requireMentorSignedIn } from "@/lib/auth";
import { verifiedTotpFactors } from "@/lib/mfa";
import { confirmTotp, enrollTotp, type MfaFormState, type StartEnrollResult } from "@/lib/mfa-enroll";
import { MFA_MESSAGES } from "@/lib/mfa-messages";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type { MfaFormState, StartEnrollResult };

/**
 * 認証アプリの登録をはじめる。前に途中でやめた未確認の認証アプリを先に消してから enroll する。
 * QR（SVG）と秘密の文字は画面に返すだけで、ログ・DB・Cookie・URL には出さない。
 */
export async function startTotpEnroll(): Promise<StartEnrollResult> {
  const { user } = await requireMentorSignedIn();
  // もう登録ずみなら、ここでは足さない（予備の追加は設定の画面で、aal2 のときだけ）
  if (verifiedTotpFactors(user).length > 0) redirect("/mentor/mfa");

  try {
    const supabase = await createSupabaseServerClient();
    return await enrollTotp(supabase, user, "スマホ");
  } catch {
    return { ok: false, message: MFA_MESSAGES.enrollFailed };
  }
}

/** 認証アプリの 6 けたで登録を確かめる。成功すると aal2 のトークンが Cookie に書かれ、/mentor へ。 */
export async function confirmTotpEnroll(_prev: MfaFormState, formData: FormData): Promise<MfaFormState> {
  const { user } = await requireMentorSignedIn();
  let message: string | null;
  try {
    const supabase = await createSupabaseServerClient();
    message = await confirmTotp(supabase, user, formData);
  } catch {
    message = MFA_MESSAGES.tryLater;
  }
  if (message) return { message };

  // redirect は例外で動くので try の外で呼ぶ
  redirect("/mentor?mfa=registered");
}
