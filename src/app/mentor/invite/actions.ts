"use server";

import { requireMentor } from "@/lib/auth";
import {
  addDays,
  buildAcceptUrl,
  inviteInputSchema,
  isUserCreatedSince,
  LEARNING_PERIOD_DAYS,
  type InviteInput,
} from "@/lib/invite";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type CreateInviteResult = { ok: true; url: string } | { ok: false; message: string };

const GENERIC_ERROR = "招待リンクを作成できませんでした。時間をおいてもう一度お試しください";

function isDuplicateEmailError(error: { status?: number; code?: string; message?: string }): boolean {
  return error.status === 422 || error.code === "email_exists" || /already/i.test(error.message ?? "");
}

/**
 * 招待リンクを作る（メールは送らない。メンターが LINE で渡す）。
 * 目的と開始日・終了予定日は service role で profiles に保存する。
 */
export async function createInvite(input: InviteInput): Promise<CreateInviteResult> {
  await requireMentor();

  const parsed = inviteInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "入力内容を確認してください" };
  }
  const { email, displayName, purpose, startDate } = parsed.data;

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!siteUrl) {
    return { ok: false, message: "サイトの URL（NEXT_PUBLIC_SITE_URL）が設定されていません" };
  }

  try {
    const admin = createSupabaseAdminClient();
    const startedAt = Date.now();
    const { data, error } = await admin.auth.admin.generateLink({
      type: "invite",
      email,
      options: { data: { display_name: displayName } },
    });
    if (error) {
      if (isDuplicateEmailError(error)) {
        return { ok: false, message: "このメールアドレスは登録済みです" };
      }
      console.error("generateLink failed", error.status, error.code);
      return { ok: false, message: GENERIC_ERROR };
    }

    // profiles の行はユーザー作成時にトリガーで作られている。
    // 再招待（未確認ユーザーの使い回し）でも新しい表示名が反映されるよう display_name も更新する。
    const { data: updated, error: updateError } = await admin
      .from("profiles")
      .update({
        display_name: displayName,
        purpose,
        start_date: startDate,
        target_end_date: startDate ? addDays(startDate, LEARNING_PERIOD_DAYS) : null,
      })
      .eq("id", data.user.id)
      .select("id");
    if (updateError || !updated || updated.length === 0) {
      console.error("profile update failed", updateError?.code ?? "no rows");
      // この呼び出しで作ったユーザーだけを消す（以前からの未確認ユーザーは消さない）
      if (isUserCreatedSince(data.user.created_at, startedAt)) {
        const { error: deleteError } = await admin.auth.admin.deleteUser(data.user.id);
        if (deleteError) console.error("rollback deleteUser failed", deleteError.status);
      }
      return { ok: false, message: "目的・開始日を保存できませんでした。もう一度お試しください" };
    }

    return { ok: true, url: buildAcceptUrl(siteUrl, data.properties.hashed_token) };
  } catch (e) {
    console.error("createInvite failed", e instanceof Error ? e.name : typeof e);
    return { ok: false, message: GENERIC_ERROR };
  }
}
