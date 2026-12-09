import { APP_NO, canWriteRetro, phaseStatuses, type ArtifactRow, type PhaseStatus, type ReviewRow } from "@/lib/development";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface MyDevelopment {
  /** 新しい順 */
  artifacts: ArtifactRow[];
  /** 新しい順 */
  reviews: ReviewRow[];
  /** PHASE_IDS の順 */
  statuses: PhaseStatus[];
  /** プロジェクトを一度でも版にしたか（振り返りを書けるか）。checkRetro を付けたときだけ調べ、付けなければ false */
  projectSaved: boolean;
}

/**
 * ログイン中ユーザー自身の成果物とレビュー（1本目のアプリ）を読み、フェーズごとの状態を返す。
 * checkRetro を付けると、振り返りを書けるか（プロジェクトの版があるか）も調べる。
 * メンターは RLS で全員分を読めるので、user_id で自分の行に絞る。
 */
export async function loadMyDevelopment(
  userId: string,
  { checkRetro = false }: { checkRetro?: boolean } = {},
): Promise<MyDevelopment> {
  const supabase = await createSupabaseServerClient();
  const [artifacts, reviews, projectSaved] = await Promise.all([
    supabase
      .from("phase_artifacts")
      .select("id, phase, body, created_at")
      .eq("user_id", userId)
      .eq("app_no", APP_NO)
      .order("created_at", { ascending: false })
      .returns<ArtifactRow[]>(),
    supabase
      .from("artifact_reviews")
      .select("id, artifact_id, phase, status, result, model, created_at")
      .eq("user_id", userId)
      .eq("app_no", APP_NO)
      .order("created_at", { ascending: false })
      .returns<ReviewRow[]>(),
    checkRetro ? canWriteRetro(supabase, userId) : Promise.resolve(false),
  ]);
  if (artifacts.error) throw new Error(`成果物を読めませんでした: ${artifacts.error.message}`);
  if (reviews.error) throw new Error(`レビューを読めませんでした: ${reviews.error.message}`);
  const a = artifacts.data ?? [];
  const r = reviews.data ?? [];
  return { artifacts: a, reviews: r, statuses: phaseStatuses(a, r, { projectSaved }), projectSaved };
}
