"use server";

import { getMentorAccess, MFA_PENDING_MESSAGE } from "@/lib/auth";
import {
  addDays,
  buildAcceptUrl,
  inviteInputSchema,
  isUserCreatedSince,
  LEARNING_PERIOD_DAYS,
  type InviteInput,
} from "@/lib/invite";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * kind: invite = 新しい学習者への招待リンク。
 *       recovery = 登録済みの学習者へのパスワード再設定リンク（パスワードを忘れた・設定前に画面を閉じた）。
 */
export type CreateInviteResult =
  | { ok: true; url: string; kind: "invite" | "recovery" }
  | { ok: false; message: string };

const GENERIC_ERROR = "招待リンクを作成できませんでした。時間をおいてもう一度お試しください";
const RECOVERY_ERROR = "パスワード再設定リンクを作成できませんでした。時間をおいてもう一度お試しください";
const NOT_LEARNER_EMAIL = "このメールアドレスは学習者のアカウントではないので、ここではリンクを作れません";
const SESSION_EXPIRED ="ログインが切れました。もう一度ログインしてください";
const NOT_MENTOR = "この操作はメンターだけができます";

function isDuplicateEmailError(error: { status?: number; code?: string; message?: string }): boolean {
  return error.status === 422 || error.code === "email_exists" || /already/i.test(error.message ?? "");
}

/**
 * 招待リンクを作る（メールは送らない。メンターが LINE で渡す）。
 * 目的と開始日・終了予定日は service role で profiles に保存する。
 * メールが登録済み（承諾済み）なら、代わりにパスワード再設定リンクを作る（学習者の記録は消さない）。
 * ログインが切れていても redirect せず ok:false を返す（入力した内容を画面に残すため）。
 */
export async function createInvite(input: InviteInput): Promise<CreateInviteResult> {
  // 二段階認証まで確かめてから先へ進む（service role・AI はこのあと）
  const access = await getMentorAccess();
  if (access === "signed_out") return { ok: false, message: SESSION_EXPIRED };
  if (access === "not_mentor") return { ok: false, message: NOT_MENTOR };
  if (access !== "ok") return { ok: false, message: MFA_PENDING_MESSAGE };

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
        // 承諾済みのユーザー。招待はできないので、パスワード再設定リンクを作る（プロフィールは変えない）
        const recovery = await admin.auth.admin.generateLink({ type: "recovery", email });
        if (recovery.error) {
          console.error("generateLink(recovery) failed", recovery.error.status, recovery.error.code);
          return { ok: false, message: RECOVERY_ERROR };
        }
        // 学習者のリンクだけを渡す。メンターの再設定リンクをここで作ると、二段階認証の前の入口になってしまう
        const recoveredId = recovery.data.user?.id;
        if (!recoveredId) return { ok: false, message: RECOVERY_ERROR };
        const { data: profile, error: profileError } = await admin
          .from("profiles")
          .select("role")
          .eq("id", recoveredId)
          .maybeSingle<{ role: string }>();
        if (profileError) {
          console.error("createInvite profile check failed", profileError.code);
          return { ok: false, message: RECOVERY_ERROR };
        }
        if (profile?.role !== "learner") return { ok: false, message: NOT_LEARNER_EMAIL };
        return {
          ok: true,
          kind: "recovery",
          url: buildAcceptUrl(siteUrl, recovery.data.properties.hashed_token, "recovery"),
        };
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

    return { ok: true, kind: "invite", url: buildAcceptUrl(siteUrl, data.properties.hashed_token, "invite") };
  } catch (e) {
    console.error("createInvite failed", e instanceof Error ? e.name : typeof e);
    return { ok: false, message: GENERIC_ERROR };
  }
}
