"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMentor } from "@/lib/auth";
import { applyMentorJudgment, MENTOR_NOTE_MAX } from "@/lib/submissions/history";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { learnerProfileInputSchema, type LearnerProfileInput } from "@/lib/invite";

export type JudgeCriterionResult = { ok: true } | { ok: false; message: string };

const GENERIC_ERROR = "判定を保存できませんでした。時間をおいてもう一度お試しください";
const NOT_FOUND = "この提出か基準が見つかりませんでした。ページを読み込み直してください";

const judgeInputSchema = z.object({
  submissionId: z.uuid({ error: "提出の指定が正しくありません" }),
  criterionId: z.string().min(1, "基準の指定が正しくありません").max(200, "基準の指定が正しくありません"),
  status: z.enum(["ok", "violated"], { error: "「合っている」か「合っていない」を選んでください" }),
  note: z.string().trim().max(MENTOR_NOTE_MAX, `ひとことは${MENTOR_NOTE_MAX}文字までにしてください`),
});

/**
 * メンターが、提出の判定（保留の考察など）を1つ書きかえる。点数と状態も計算し直す。
 * submissions は RLS で select しかできないので、メンターと確かめたあと service role で更新する。
 * 課題ファイルは読み直さない。保存された judgments の deduct をそのまま使う。
 */
export async function judgeCriterion(
  submissionId: string,
  criterionId: string,
  status: "ok" | "violated",
  note: string,
): Promise<JudgeCriterionResult> {
  await requireMentor();

  const parsed = judgeInputSchema.safeParse({ submissionId, criterionId, status, note });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "入力内容を確認してください" };
  }
  const input = parsed.data;

  try {
    const admin = createSupabaseAdminClient();
    const { data: row, error } = await admin
      .from("submissions")
      .select("user_id, max_score, judgments")
      .eq("id", input.submissionId)
      .maybeSingle<{ user_id: string; max_score: number; judgments: unknown }>();
    if (error) {
      console.error("judgeCriterion select failed", error.code, error.message);
      return { ok: false, message: GENERIC_ERROR };
    }
    const next = row && applyMentorJudgment(row.judgments, row.max_score, input);
    if (!row || !next) return { ok: false, message: NOT_FOUND };

    const { data: updated, error: updateError } = await admin
      .from("submissions")
      .update({ judgments: next.judgments, score: next.score, status: next.status })
      .eq("id", input.submissionId)
      .select("id");
    if (updateError || !updated || updated.length === 0) {
      console.error("judgeCriterion update failed", updateError?.code ?? "no rows", updateError?.message);
      return { ok: false, message: GENERIC_ERROR };
    }

    revalidatePath(`/mentor/learners/${row.user_id}`);
    revalidatePath("/mentor");
    return { ok: true };
  } catch (e) {
    console.error("judgeCriterion failed", e instanceof Error ? e.name : typeof e);
    return { ok: false, message: GENERIC_ERROR };
  }
}

export type UpdateLearnerProfileResult = { ok: true } | { ok: false; message: string };

const FAILED = "保存できませんでした。時間をおいてもう一度お試しください";
const PROFILE_NOT_FOUND = "学習者が見つかりません。画面を読み込み直してください";

/**
 * メンターが学習者の開始日・目標の終了日・目的を直す（招待のあとの修正用）。
 * profiles のこの列は学習者本人には書けないので、メンターを確かめたあと service role で更新する。
 * 終了日は開始日から計算しない（学習者が延ばした日付を上書きしないため）。
 * target_date_changes には書かない（学習者本人の延長の記録だけを残す表）。
 */
export async function updateLearnerProfile(input: LearnerProfileInput): Promise<UpdateLearnerProfileResult> {
  // メンターでなければ 404、未ログインなら /login へ（try の外で呼ぶ）
  await requireMentor();

  const parsed = learnerProfileInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "入力内容を確認してください" };
  }
  const { id, purpose, startDate, targetEndDate } = parsed.data;

  try {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("profiles")
      .update({ purpose, start_date: startDate, target_end_date: targetEndDate })
      .eq("id", id)
      // メンターの行は変えない
      .eq("role", "learner")
      .select("id");
    if (error) {
      console.error("updateLearnerProfile failed", error.code);
      return { ok: false, message: FAILED };
    }
    if (!data || data.length === 0) return { ok: false, message: PROFILE_NOT_FOUND };
  } catch (e) {
    console.error("updateLearnerProfile failed", e instanceof Error ? e.name : typeof e);
    return { ok: false, message: FAILED };
  }

  revalidatePath("/mentor");
  revalidatePath(`/mentor/learners/${id}`);
  return { ok: true };
}
