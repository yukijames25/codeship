"use server";

import { redirect } from "next/navigation";
import { requireMentorSignedIn } from "@/lib/auth";
import { isSixDigits, safeMfaNext, verifiedTotpFactors } from "@/lib/mfa";
import { MFA_MESSAGES } from "@/lib/mfa-messages";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { MfaFormState } from "../setup/actions";

export type { MfaFormState };

/**
 * ログイン後の確認: challenge → verify。成功すると aal2 のトークンが Cookie に書かれ、next へ。
 * factorId は自分の確認ずみの認証アプリだけ（ほかは最初の 1 つ）。next は safeMfaNext を通す。
 */
export async function verifyTotp(_prev: MfaFormState, formData: FormData): Promise<MfaFormState> {
  const { user } = await requireMentorSignedIn();
  const code = String(formData.get("code") ?? "").trim();
  if (!isSixDigits(code)) return { message: MFA_MESSAGES.notSixDigits };

  const verified = verifiedTotpFactors(user);
  if (verified.length === 0) redirect("/mentor/mfa/setup");
  const asked = String(formData.get("factorId") ?? "");
  const factorId = verified.includes(asked) ? asked : verified[0];

  try {
    const supabase = await createSupabaseServerClient();
    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId });
    if (challengeError || !challenge) return { message: MFA_MESSAGES.tryLater };
    const { error } = await supabase.auth.mfa.verify({ factorId, challengeId: challenge.id, code });
    if (error) return { message: MFA_MESSAGES.wrongCode };
  } catch {
    return { message: MFA_MESSAGES.tryLater };
  }

  // redirect は例外で動くので try の外で呼ぶ
  redirect(safeMfaNext(String(formData.get("next") ?? "")));
}
