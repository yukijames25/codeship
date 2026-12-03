"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface AcceptInviteState {
  message: string | null;
}

const INVALID_LINK_MESSAGE = "招待リンクが無効か期限切れです。メンターに新しいリンクをもらってください";

/**
 * 「招待を受ける」ボタン（POST）でだけ招待トークンを使う。
 * GET（LINE のリンクプレビューなど）ではトークンを消費しない。
 * 行き先は固定の /auth/set-password。フォームの値からは決めない。
 */
export async function acceptInvite(_prev: AcceptInviteState, formData: FormData): Promise<AcceptInviteState> {
  const tokenHash = formData.get("token_hash");
  if (typeof tokenHash !== "string" || tokenHash === "") return { message: INVALID_LINK_MESSAGE };

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.verifyOtp({ type: "invite", token_hash: tokenHash });
    if (error) return { message: INVALID_LINK_MESSAGE };
  } catch {
    return { message: INVALID_LINK_MESSAGE };
  }

  redirect("/auth/set-password");
}
