"use server";

import { redirect } from "next/navigation";
import { needsMfaForPasswordChange, PASSWORD_MFA_VERIFY_URL } from "@/lib/mfa";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface SetPasswordState {
  message: string | null;
}

const MIN_PASSWORD_LENGTH = 8;
const TRY_LATER = "パスワードを設定できませんでした。時間をおいてもう一度お試しください";

export async function setPassword(_prev: SetPasswordState, formData: FormData): Promise<SetPasswordState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (password.length < MIN_PASSWORD_LENGTH) {
    return { message: "パスワードは8文字以上にしてください" };
  }
  if (password !== confirm) {
    return { message: "確認用のパスワードが一致しません" };
  }

  // updateUser の前に、二段階認証の確認が要るかを決める。
  // 再設定リンクのセッションは aal1 なので、メールを開けただけの人にメンターのパスワードを変えさせない。
  // Server Action はページを通らずに直接呼べるので、ここが本当の守り。
  let mfa: "allow" | "verify" | "error";
  let supabase: Awaited<ReturnType<typeof createSupabaseServerClient>> | null = null;
  try {
    supabase = await createSupabaseServerClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      return { message: "ログインの有効期限が切れました。メンターに新しいリンクをもらってください" };
    }
    mfa = await needsMfaForPasswordChange(supabase);
  } catch {
    mfa = "error";
  }
  // redirect は例外で動くので try の外で呼ぶ
  if (mfa === "verify") redirect(PASSWORD_MFA_VERIFY_URL);
  // 読めないときは止める側にたおす（学習者を verify へ送らないため redirect はしない）
  if (mfa === "error" || !supabase) return { message: TRY_LATER };

  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      return { message: "パスワードを設定できませんでした。別のパスワードでもう一度お試しください" };
    }
  } catch {
    return { message: TRY_LATER };
  }

  redirect("/");
}
