"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface LoginState {
  message: string | null;
}

const WRONG_CREDENTIALS = "メールアドレスかパスワードが違います";

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { message: WRONG_CREDENTIALS };

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { message: WRONG_CREDENTIALS };
  } catch {
    return { message: "ログインできませんでした。時間をおいてもう一度お試しください" };
  }

  // redirect は例外で動くので try の外で呼ぶ
  redirect("/");
}
