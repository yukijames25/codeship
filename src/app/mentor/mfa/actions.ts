"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { MENTOR_MFA_POLICY } from "@/config/mfa";
import { MFA_PENDING_MESSAGE, requireMentorSignedIn } from "@/lib/auth";
import { readMentorMfaState } from "@/lib/mfa";
import { confirmTotp, enrollTotp, type MfaFormState, type StartEnrollResult } from "@/lib/mfa-enroll";
import { MFA_MESSAGES } from "@/lib/mfa-messages";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type { MfaFormState, StartEnrollResult };

const SETTINGS_PATH = "/mentor/mfa";

type Entry =
  | { kind: "ok"; supabase: SupabaseClient; user: User; verifiedFactorIds: string[] }
  | { kind: "pending" }
  | { kind: "error" };

/**
 * 設定画面の action の入口。メンターで、かつ aal2（コードを確かめたあと）のときだけ先へ進む。
 * aal は getClaims() で確かめる（読めないときは aal1 として止める）。
 */
async function enterSettings(): Promise<Entry> {
  const { user } = await requireMentorSignedIn();
  try {
    const supabase = await createSupabaseServerClient();
    const state = await readMentorMfaState(supabase, user);
    if (state.currentLevel !== "aal2") return { kind: "pending" };
    return { kind: "ok", supabase, user, verifiedFactorIds: state.verifiedFactorIds };
  } catch {
    return { kind: "error" };
  }
}

/** 認証アプリを1つ消す。自分の確認ずみのものだけ。required のときは最後の1つを消さない。 */
export async function removeTotpFactor(factorId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const entry = await enterSettings();
  if (entry.kind === "pending") return { ok: false, message: MFA_PENDING_MESSAGE };
  if (entry.kind === "error") return { ok: false, message: MFA_MESSAGES.tryLater };

  if (typeof factorId !== "string" || !entry.verifiedFactorIds.includes(factorId)) {
    return { ok: false, message: MFA_MESSAGES.factorNotFound };
  }
  if (entry.verifiedFactorIds.length <= 1 && MENTOR_MFA_POLICY === "required") {
    return { ok: false, message: MFA_MESSAGES.lastFactor };
  }

  try {
    const { error } = await entry.supabase.auth.mfa.unenroll({ factorId });
    if (error) return { ok: false, message: MFA_MESSAGES.removeFailed };
  } catch {
    return { ok: false, message: MFA_MESSAGES.removeFailed };
  }
  revalidatePath(SETTINGS_PATH);
  return { ok: true };
}

/** 予備の認証アプリの登録をはじめる（aal2 のときだけ）。中身ははじめての登録と同じ。 */
export async function startBackupEnroll(): Promise<StartEnrollResult> {
  const entry = await enterSettings();
  if (entry.kind === "pending") return { ok: false, message: MFA_PENDING_MESSAGE };
  if (entry.kind === "error") return { ok: false, message: MFA_MESSAGES.enrollFailed };
  return enrollTotp(entry.supabase, entry.user, "予備");
}

/** 予備の認証アプリを 6 けたで確かめる。成功したら設定の画面にもどる。 */
export async function confirmBackupEnroll(_prev: MfaFormState, formData: FormData): Promise<MfaFormState> {
  const entry = await enterSettings();
  if (entry.kind === "pending") return { message: MFA_PENDING_MESSAGE };
  if (entry.kind === "error") return { message: MFA_MESSAGES.tryLater };

  const message = await confirmTotp(entry.supabase, entry.user, formData);
  if (message) return { message };

  revalidatePath(SETTINGS_PATH);
  // redirect は例外で動くので try の外で呼ぶ
  redirect(SETTINGS_PATH);
}
