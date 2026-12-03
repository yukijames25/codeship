"use server";

import { z } from "zod";
import { MAX_FILE_CHARS, MAX_REFLECTION_CHARS } from "@/config/limits";
import { getUserIdOrNull } from "@/lib/auth";
import { getAssignment } from "@/lib/content/load";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface DraftInput {
  html: string;
  css: string;
  js: string;
  reflection: string;
}

export type SaveDraftResult =
  | { ok: true; savedAt: string }
  /** showToUser: 学習者が自分で直せる理由（文字数オーバー・ログイン切れ）なら true。画面に message をそのまま見せる */
  | { ok: false; message: string; showToUser: boolean };

const SAVE_FAILED = "下書きを保存できませんでした";
const SESSION_EXPIRED = "ログインが切れました。書いた内容をコピーしてから、もう一度ログインしてください";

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

/** 自分の下書きを保存する（無ければ作る）。失敗しても例外にせず ok:false を返す。 */
export async function saveDraft(assignmentId: string, draft: DraftInput): Promise<SaveDraftResult> {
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
    const { html, css, js, reflection } = parsed.data;
    const savedAt = new Date().toISOString();

    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.from("drafts").upsert(
      {
        user_id: userId,
        assignment_id: assignmentId,
        html,
        css,
        js,
        reflection,
        // updated_at を更新するトリガーは無いので、ここで入れる
        updated_at: savedAt,
      },
      { onConflict: "user_id,assignment_id" },
    );
    if (error) {
      console.error("saveDraft failed", error.code, error.message);
      return { ok: false, message: SAVE_FAILED, showToUser: false };
    }
    return { ok: true, savedAt };
  } catch (e) {
    console.error("saveDraft failed", e);
    return { ok: false, message: SAVE_FAILED, showToUser: false };
  }
}
