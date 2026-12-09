import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { contentTypeFor, ENTRY_FILE, isAllowedPath } from "@/lib/project/files";
import { PUBLIC_ID_RE } from "@/lib/project/public-host";

/**
 * 公開している版から、1つのファイルを読む（service role。Cookie は使わない）。
 * path は生のパス（デコードしない）。`isAllowedPath` を通るものだけを引くので、
 * `..`・`%2e%2e`・`%2F`・`\`・`//` などでは、プロジェクトの外にもほかのファイルにも出られない。
 * 空のパスは index.html。見つからないときは、理由を問わず null。
 */
export async function loadPublishedFile(
  publicId: string,
  path: string,
): Promise<{ body: string; contentType: string } | null> {
  if (!PUBLIC_ID_RE.test(publicId)) return null;
  const filePath = path === "" ? ENTRY_FILE : path;
  if (!isAllowedPath(filePath)) return null;

  const admin = createSupabaseAdminClient();
  const { data: project, error: projectError } = await admin
    .from("projects")
    .select("id, published_version_id")
    .eq("public_id", publicId)
    .not("published_version_id", "is", null)
    .maybeSingle();
  if (projectError) throw new Error(`公開プロジェクトの読み込みに失敗しました: ${projectError.message}`);
  if (!project?.published_version_id) return null;

  const { data: version, error: versionError } = await admin
    .from("project_versions")
    .select("files")
    .eq("id", project.published_version_id)
    .eq("project_id", project.id)
    .maybeSingle();
  if (versionError) throw new Error(`公開した版の読み込みに失敗しました: ${versionError.message}`);

  const files: unknown = version?.files;
  if (typeof files !== "object" || files === null || Array.isArray(files)) return null;
  if (!Object.hasOwn(files, filePath)) return null;
  const body = (files as Record<string, unknown>)[filePath];
  if (typeof body !== "string") return null;
  return { body, contentType: contentTypeFor(filePath) };
}
