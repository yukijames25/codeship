import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProjectFiles } from "./files";

/** アプリの番号（今は1つ目だけ） */
export const PROJECT_APP_NO = 1;

export type ProjectRow = {
  id: string;
  name: string;
  files: ProjectFiles;
  public_id: string | null;
  published_version_id: string | null;
  updated_at: string;
};

/** 版の一覧の1行（files は含めない） */
export type VersionSummary = { id: string; note: string; created_at: string };

export type VersionRow = VersionSummary & { project_id: string; files: ProjectFiles };

/** 自分のプロジェクト（app_no = 1）を、ユーザーのクライアント（RLS あり）で読む。無ければ null、読めなければ例外。 */
export async function loadOwnProject(supabase: SupabaseClient, userId: string): Promise<ProjectRow | null> {
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, files, public_id, published_version_id, updated_at")
    .eq("user_id", userId)
    .eq("app_no", PROJECT_APP_NO)
    .maybeSingle<ProjectRow>();
  if (error) throw new Error(`projects: ${error.message}`);
  return data ?? null;
}

/** プロジェクトの版を新しい順に読む（files は含めない）。 */
export async function listVersions(supabase: SupabaseClient, projectId: string): Promise<VersionSummary[]> {
  const { data, error } = await supabase
    .from("project_versions")
    .select("id, note, created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`project_versions: ${error.message}`);
  return (data ?? []) as VersionSummary[];
}

/** 版を1つ読む（RLS で読めるものだけ）。無ければ null。持ち主の確認は呼ぶ側で project_id を見る。 */
export async function loadVersion(supabase: SupabaseClient, versionId: string): Promise<VersionRow | null> {
  const { data, error } = await supabase
    .from("project_versions")
    .select("id, project_id, files, note, created_at")
    .eq("id", versionId)
    .maybeSingle<VersionRow>();
  if (error) throw new Error(`project_versions: ${error.message}`);
  return data ?? null;
}
