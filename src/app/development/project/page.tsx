import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Nav } from "@/app/_components/nav";
import { requireUser } from "@/lib/auth";
import { getAssignment } from "@/lib/content/load";
import { getLesson } from "@/lib/content/lesson";
import { relatedLinksFor } from "@/lib/project/guide-links";
import type { ProjectGuide } from "@/lib/project/guide-types";
import { listVersions, loadOwnProject, loadVersion } from "@/lib/project/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  publishProject,
  restoreProjectVersion,
  saveProjectDraft,
  saveProjectVersion,
  unpublishProject,
} from "./actions";
import { ProjectEditor } from "./project-editor";
import { StartForm } from "./start-form";
import { VersionView } from "./version-view";

export const metadata: Metadata = { title: "実装 | codeship" };
// ログイン中のユーザーのプロジェクトを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const actions = { saveProjectDraft, saveProjectVersion, restoreProjectVersion, publishProject, unpublishProject };

export default async function ProjectPage(props: { searchParams: Promise<{ version?: string | string[] }> }) {
  const { userId, profile } = await requireUser();
  if (profile.phase !== "development") redirect("/development/start");
  const { version: versionParam } = await props.searchParams;

  const supabase = await createSupabaseServerClient();
  const project = await loadOwnProject(supabase, userId);

  let body: React.ReactNode;
  if (!project) {
    body = (
      <>
        <p>
          ここでは、企画・設計にそって、アプリのコード（HTML・CSS・JavaScript）を書いて動かします。まず、始め方を選んでください。
        </p>
        <StartForm />
      </>
    );
  } else if (typeof versionParam === "string") {
    // 版を見る。自分のプロジェクトの版でなければ（メンターは RLS で読めても）見せない
    const version = UUID_RE.test(versionParam) ? await loadVersion(supabase, versionParam) : null;
    if (!version || version.project_id !== project.id) notFound();
    body = <VersionView userId={userId} version={version} />;
  } else {
    const versions = await listVersions(supabase, project.id);
    const host = process.env.PUBLIC_APP_HOST?.trim();
    const publishedUrl = host && project.public_id ? `https://${host}/p/${project.public_id}/` : null;
    // 道すじの読みこみ（loadProjectGuide(guideTemplateOf(project.files))）は別のタスクでつなぐ
    const guide: ProjectGuide | null = null;
    body = (
      <ProjectEditor
        userId={userId}
        initialFiles={project.files}
        initialUpdatedAt={project.updated_at}
        versions={versions}
        publishedVersionId={project.published_version_id}
        publishedUrl={publishedUrl}
        guide={guide}
        relatedLinks={relatedLinksFor(guide, { assignment: getAssignment, lesson: getLesson })}
        actions={actions}
      />
    );
  }

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-wide space-y-8">
        <div>
          <p className="meta mb-4">
            <Link href="/" className="text-link underline underline-offset-4">
              ホームへ戻る
            </Link>
          </p>
          <p className="meta">開発期</p>
          <h1 className="page-title">実装</h1>
        </div>
        {body}
      </main>
    </>
  );
}
