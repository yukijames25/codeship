import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isSixDigits } from "@/lib/mfa";
import { MFA_MESSAGES } from "@/lib/mfa-messages";

/**
 * 認証アプリの登録の中身（はじめての登録と、設定画面の予備の追加で共有する）。
 * Server Action のファイル（"use server"）に置くと、それ自体が外から呼べる action になるので、ここに分ける。
 * 呼ぶ側が先に入口（requireMentorSignedIn・aal2 の確認）を通すこと。
 */

export type StartEnrollResult =
  | { ok: true; factorId: string; qrDataUrl: string; secretGroups: string; otpauthUri: string | null }
  | { ok: false; message: string };

export interface MfaFormState {
  message: string | null;
}

type FactorLike = { id: string; factor_type: string; status: string };

/** 自分の、まだ確認していない（途中でやめた）認証アプリの factor ID */
export function unverifiedTotpFactors(user: { factors?: FactorLike[] }): string[] {
  return (user.factors ?? []).filter((f) => f.factor_type === "totp" && f.status === "unverified").map((f) => f.id);
}

const SVG_DATA_PREFIX = "data:image/svg+xml;utf-8,";

/**
 * QR の SVG を img に入れられる data URL にする。
 * supabase-js は qr_code の頭に "data:image/svg+xml;utf-8," を付けて返す（中の SVG はエンコードされていない）。
 * 頭を二重に付けると画像が出ないので、付いていれば外してからエンコードし直す。
 */
export function qrSvgDataUrl(qrCode: string): string {
  const svg = qrCode.startsWith(SVG_DATA_PREFIX) ? qrCode.slice(SVG_DATA_PREFIX.length) : qrCode;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * スマホのアプリ（iPhone の「パスワード」など）に直接追加するリンク。
 * otpauth://totp/ で始まるときだけ返し、それ以外は null（リンクを出さない）。
 */
export function safeOtpauthUri(uri: string | undefined): string | null {
  return typeof uri === "string" && uri.startsWith("otpauth://totp/") ? uri : null;
}

/** 秘密の文字を 4 文字ずつ空白で区切る（書き写しやすくする） */
function groupSecret(secret: string): string {
  return (secret.match(/.{1,4}/g) ?? []).join(" ");
}

/**
 * 前に途中でやめた未確認の認証アプリを先に消してから enroll する。
 * 名前はユーザーの中で重ならないよう「<prefix>-<秒までの日時>」にする。
 * QR（SVG）と秘密の文字は画面に返すだけで、ログ・DB・Cookie・URL には出さない。
 */
export async function enrollTotp(supabase: SupabaseClient, user: User, prefix: string): Promise<StartEnrollResult> {
  try {
    for (const factorId of unverifiedTotpFactors(user)) {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) return { ok: false, message: MFA_MESSAGES.enrollFailed };
    }

    const friendlyName = `${prefix}-${new Date().toISOString().slice(0, 19)}`;
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName, issuer: "codeship" });
    if (error || !data) return { ok: false, message: MFA_MESSAGES.enrollFailed };

    return {
      ok: true,
      factorId: data.id,
      qrDataUrl: qrSvgDataUrl(data.totp.qr_code),
      secretGroups: groupSecret(data.totp.secret),
      otpauthUri: safeOtpauthUri(data.totp.uri),
    };
  } catch {
    return { ok: false, message: MFA_MESSAGES.enrollFailed };
  }
}

/**
 * フォームの 6 けたで、自分の未確認の認証アプリを確かめる。
 * 成功なら null（呼ぶ側が try の外で redirect する）、だめならメッセージ。
 */
export async function confirmTotp(supabase: SupabaseClient, user: User, formData: FormData): Promise<string | null> {
  const code = String(formData.get("code") ?? "").trim();
  if (!isSixDigits(code)) return MFA_MESSAGES.notSixDigits;

  // 自分の未確認の認証アプリだけを確かめる
  const factorId = String(formData.get("factorId") ?? "");
  if (!unverifiedTotpFactors(user).includes(factorId)) return MFA_MESSAGES.setupRestart;

  try {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (error) return MFA_MESSAGES.wrongCode;
  } catch {
    return MFA_MESSAGES.tryLater;
  }
  return null;
}
