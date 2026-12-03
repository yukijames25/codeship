"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface SetPasswordState {
  message: string | null;
}

const MIN_PASSWORD_LENGTH = 8;

export async function setPassword(_prev: SetPasswordState, formData: FormData): Promise<SetPasswordState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (password.length < MIN_PASSWORD_LENGTH) {
    return { message: "パスワードは8文字以上にしてください" };
  }
  if (password !== confirm) {
    return { message: "確認用のパスワードが一致しません" };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      return { message: "ログインの有効期限が切れました。メンターに新しいリンクをもらってください" };
    }
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      return { message: "パスワードを設定できませんでした。別のパスワードでもう一度お試しください" };
    }
  } catch {
    return { message: "パスワードを設定できませんでした。時間をおいてもう一度お試しください" };
  }

  redirect("/");
}
