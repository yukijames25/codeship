"use server";

import { redirect } from "next/navigation";
import { requireMentorSignedIn } from "@/lib/auth";
import { isSixDigits, verifiedTotpFactors } from "@/lib/mfa";
import { MFA_MESSAGES } from "@/lib/mfa-messages";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type StartEnrollResult =
  | { ok: true; factorId: string; qrDataUrl: string; secretGroups: string }
  | { ok: false; message: string };

export interface MfaFormState {
  message: string | null;
}

type FactorLike = { id: string; factor_type: string; status: string };

/** 自分の、まだ確認していない（途中でやめた）認証アプリの factor ID */
function unverifiedTotpFactors(user: { factors?: FactorLike[] }): string[] {
  return (user.factors ?? []).filter((f) => f.factor_type === "totp" && f.status === "unverified").map((f) => f.id);
}

/** 秘密の文字を 4 文字ずつ空白で区切る（書き写しやすくする） */
function groupSecret(secret: string): string {
  return (secret.match(/.{1,4}/g) ?? []).join(" ");
}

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
    for (const factorId of unverifiedTotpFactors(user)) {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) return { ok: false, message: MFA_MESSAGES.enrollFailed };
    }

    // 名前はユーザーの中で重ならないよう、秒までの日時を付ける
    const friendlyName = `スマホ-${new Date().toISOString().slice(0, 19)}`;
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName, issuer: "codeship" });
    if (error || !data) return { ok: false, message: MFA_MESSAGES.enrollFailed };

    return {
      ok: true,
      factorId: data.id,
      qrDataUrl: `data:image/svg+xml;utf-8,${encodeURIComponent(data.totp.qr_code)}`,
      secretGroups: groupSecret(data.totp.secret),
    };
  } catch {
    return { ok: false, message: MFA_MESSAGES.enrollFailed };
  }
}

/** 認証アプリの 6 けたで登録を確かめる。成功すると aal2 のトークンが Cookie に書かれ、/mentor へ。 */
export async function confirmTotpEnroll(_prev: MfaFormState, formData: FormData): Promise<MfaFormState> {
  const { user } = await requireMentorSignedIn();
  const code = String(formData.get("code") ?? "").trim();
  if (!isSixDigits(code)) return { message: MFA_MESSAGES.notSixDigits };

  // 自分の未確認の認証アプリだけを確かめる
  const factorId = String(formData.get("factorId") ?? "");
  if (!unverifiedTotpFactors(user).includes(factorId)) return { message: MFA_MESSAGES.setupRestart };

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (error) return { message: MFA_MESSAGES.wrongCode };
  } catch {
    return { message: MFA_MESSAGES.tryLater };
  }

  // redirect は例外で動くので try の外で呼ぶ
  redirect("/mentor?mfa=registered");
}
