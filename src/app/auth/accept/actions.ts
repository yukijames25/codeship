"use server";

import { redirect } from "next/navigation";
import { buildAcceptPath, parseAcceptType, type AcceptType } from "@/lib/invite";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface AcceptInviteState {
  message: string | null;
}

const INVALID_LINK_MESSAGE: Record<AcceptType, string> = {
  invite: "招待リンクが無効か期限切れです。メンターに新しいリンクをもらってください",
  recovery: "パスワード再設定リンクが無効か期限切れです。メンターに新しいリンクをもらってください",
};

const SIGNED_IN_MESSAGE =
  "別のアカウントでログイン中です。ログアウトしてから、もう一度このリンクを開いてください";

/**
 * 「招待を受ける」「パスワードを再設定する」ボタン（POST）でだけトークンを使う。
 * GET（LINE のリンクプレビューなど）ではトークンを消費しない。
 * type は invite / recovery のどちらかだけ（それ以外は invite）。
 * 行き先は固定の /auth/set-password。フォームの値からは決めない。
 * 誰かがログイン中なら使わない（メンターが試しに押して、ログイン中のアカウントが入れ替わらないように）。
 */
export async function acceptInvite(_prev: AcceptInviteState, formData: FormData): Promise<AcceptInviteState> {
  const type = parseAcceptType(formData.get("type"));
  const invalid = { message: INVALID_LINK_MESSAGE[type] };
  const tokenHash = formData.get("token_hash");
  if (typeof tokenHash !== "string" || tokenHash === "") return invalid;

  try {
    const supabase = await createSupabaseServerClient();
    const { data: current } = await supabase.auth.getUser();
    if (current?.user) return { message: SIGNED_IN_MESSAGE };
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error) return invalid;
  } catch {
    return invalid;
  }

  redirect("/auth/set-password");
}

/** ログイン中のアカウントからログアウトして、同じリンクの確認画面に戻る（トークンは使わない）。 */
export async function logoutBeforeAccept(formData: FormData): Promise<void> {
  const tokenHash = formData.get("token_hash");
  const type = parseAcceptType(formData.get("type"));
  try {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  } catch (e) {
    console.error("logoutBeforeAccept failed", e instanceof Error ? e.name : typeof e);
  }
  redirect(typeof tokenHash === "string" && tokenHash !== "" ? buildAcceptPath(tokenHash, type) : "/login");
}
