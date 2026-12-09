"use server";

import { revalidatePath } from "next/cache";
import { requireMentor } from "@/lib/auth";
import { learnerProfileInputSchema, type LearnerProfileInput } from "@/lib/invite";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type UpdateLearnerProfileResult = { ok: true } | { ok: false; message: string };

const FAILED = "保存できませんでした。時間をおいてもう一度お試しください";
const NOT_FOUND = "学習者が見つかりません。画面を読み込み直してください";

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
    if (!data || data.length === 0) return { ok: false, message: NOT_FOUND };
  } catch (e) {
    console.error("updateLearnerProfile failed", e instanceof Error ? e.name : typeof e);
    return { ok: false, message: FAILED };
  }

  revalidatePath("/mentor");
  revalidatePath(`/mentor/learners/${id}`);
  return { ok: true };
}
