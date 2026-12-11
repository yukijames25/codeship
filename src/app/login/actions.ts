"use server";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { MENTOR_MFA_POLICY } from "@/config/mfa";
import { mentorMfaGate, readMentorMfaState } from "@/lib/mfa";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CANNOT_REACH_SERVER, WRONG_CREDENTIALS, loginErrorMessage } from "@/lib/login-error";

export interface LoginState {
  message: string | null;
}

/**
 * ログインのあとの行き先。メンターは二段階認証の状態で登録・確認・/mentor に分ける。
 * 学習者と、役割が読めないときはこれまでどおり "/"（メンターの画面は requireMentor がもう一度守る）。
 */
async function afterLoginPath(supabase: SupabaseClient, user: User): Promise<string> {
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single<{ role: "learner" | "mentor" }>();
    if (error || !data || data.role !== "mentor") return "/";

    const gate = mentorMfaGate(MENTOR_MFA_POLICY, await readMentorMfaState(supabase, user));
    if (gate === "enroll") return "/mentor/mfa/setup";
    if (gate === "verify") return "/mentor/mfa/verify";
    return "/mentor";
  } catch {
    return "/";
  }
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { message: WRONG_CREDENTIALS };

  let next = "/";
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { message: loginErrorMessage(error) };
    if (data.user) next = await afterLoginPath(supabase, data.user);
  } catch {
    return { message: CANNOT_REACH_SERVER };
  }

  // redirect は例外で動くので try の外で呼ぶ
  redirect(next);
}
