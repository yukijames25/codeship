"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CANNOT_REACH_SERVER, WRONG_CREDENTIALS, loginErrorMessage } from "@/lib/login-error";

export interface LoginState {
  message: string | null;
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { message: WRONG_CREDENTIALS };

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { message: loginErrorMessage(error) };
  } catch {
    return { message: CANNOT_REACH_SERVER };
  }

  // redirect は例外で動くので try の外で呼ぶ
  redirect("/");
}
