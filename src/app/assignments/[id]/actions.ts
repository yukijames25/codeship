"use server";

import { z } from "zod";
import { MAX_FILE_CHARS, MAX_REFLECTION_CHARS } from "@/config/limits";
import { getUserIdOrNull } from "@/lib/auth";
import { getAssignment } from "@/lib/content/load";
import type { SaveDraftResult } from "@/lib/draft-version";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface DraftInput {
  html: string;
  css: string;
  js: string;
  reflection: string;
}

export type { SaveDraftResult };

const SAVE_FAILED = "下書きを保存できませんでした";
const SESSION_EXPIRED = "ログインが切れました。書いた内容をコピーしてから、もう一度ログインしてください";
const CONFLICT = "別の画面（タブ）で新しい内容が保存されています。ページを再読み込みしてください";
/** 一意制約違反（同じ user_id・assignment_id の行がもうある） */
const UNIQUE_VIOLATION = "23505";

function tooLong(max: number): string {
  return `文字数が多すぎます（上限 ${max.toLocaleString("ja-JP")} 文字）`;
}

const fileSchema = z.string().max(MAX_FILE_CHARS, { error: tooLong(MAX_FILE_CHARS) });
const draftSchema = z.object({
  html: fileSchema,
  css: fileSchema,
  js: fileSchema,
  reflection: z.string().max(MAX_REFLECTION_CHARS, { error: tooLong(MAX_REFLECTION_CHARS) }),
});

/** 読み込んだときの updated_at。下書きが無かったときは null。 */
const baseSchema = z
  .string()
  .max(64)
  .refine((s) => !Number.isNaN(Date.parse(s)))
  .nullable();

/**
 * 自分の下書きを保存する（無ければ作る）。失敗しても例外にせず ok:false を返す。
 *
 * baseUpdatedAt は、この画面が読み込んだ（または最後に保存した）ときの updated_at。
 * 保存されている updated_at がそれと違う（＝別の画面やタブで新しく保存された）ときは上書きせず、
 * conflict: true で返す（戻るボタンで出た古い画面や、2つ目のタブが新しい下書きを消さないように）。
 */
export async function saveDraft(
  assignmentId: string,
  draft: DraftInput,
  baseUpdatedAt: string | null,
): Promise<SaveDraftResult> {
  try {
    // クライアントから自動で呼ばれるので、未ログインでも redirect しない（画面の内容を失わないため）
    const userId = await getUserIdOrNull();
    if (!userId) return { ok: false, message: SESSION_EXPIRED, showToUser: true };

    if (typeof assignmentId !== "string" || !getAssignment(assignmentId)) {
      return { ok: false, message: "課題が見つかりません", showToUser: false };
    }
    const parsed = draftSchema.safeParse(draft);
    if (!parsed.success) {
      const issue = parsed.error.issues.find((i) => i.code === "too_big");
      if (issue) return { ok: false, message: issue.message, showToUser: true };
      return { ok: false, message: "入力内容が正しくありません", showToUser: false };
    }
    const base = baseSchema.safeParse(baseUpdatedAt);
    if (!base.success) return { ok: false, message: "入力内容が正しくありません", showToUser: false };

    const { html, css, js, reflection } = parsed.data;
    // updated_at を更新するトリガーは無いので、ここで入れる
    const row = { html, css, js, reflection, updated_at: new Date().toISOString() };

    const supabase = await createSupabaseServerClient();
    const drafts = supabase.from("drafts");
    const { data, error } =
      base.data === null
        ? // まだ下書きが無かった: 作る。ほかの画面が先に作っていたら一意制約で失敗する（＝衝突）
          await drafts.insert({ user_id: userId, assignment_id: assignmentId, ...row }).select("updated_at")
        : // 読み込んだときから誰も保存していないときだけ更新する
          await drafts
            .update(row)
            .eq("user_id", userId)
            .eq("assignment_id", assignmentId)
            .eq("updated_at", base.data)
            .select("updated_at");
    if (error) {
      if (error.code === UNIQUE_VIOLATION) return { ok: false, conflict: true, message: CONFLICT, showToUser: true };
      console.error("saveDraft failed", error.code, error.message);
      return { ok: false, message: SAVE_FAILED, showToUser: false };
    }
    const saved = (data as { updated_at: string }[] | null)?.[0];
    if (!saved) return { ok: false, conflict: true, message: CONFLICT, showToUser: true };
    // DB が返した形のまま返す（次の保存でそのまま比べるため。Date に通すとマイクロ秒が落ちる）
    return { ok: true, savedAt: saved.updated_at };
  } catch (e) {
    console.error("saveDraft failed", e);
    return { ok: false, message: SAVE_FAILED, showToUser: false };
  }
}
