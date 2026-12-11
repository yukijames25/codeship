import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Nav } from "@/app/_components/nav";
import { requireUser } from "@/lib/auth";
import { getAssignment } from "@/lib/content/load";
import { getLesson } from "@/lib/content/lesson";
import { reviewFirstLink } from "@/lib/development";
import { guideTemplateOf, relatedTitlesFor } from "@/lib/project/guide-links";
import { libUpdateNeeded } from "@/lib/project/lib-update";
import { listVersions, loadOwnProject, loadVersion } from "@/lib/project/server";
import { loadProjectGuide, loadProjectTemplate, type ProjectGuide, type TemplateId } from "@/lib/project/templates";
import { configuredPublicAppHost, publicProjectUrl } from "@/lib/project/public-host";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadMyDevelopment } from "../load-development";
import {
  publishProject,
  refreshProjectLib,
  restoreProjectVersion,
  saveProjectDraft,
  saveProjectVersion,
  unpublishProject,
} from "./actions";
import { hintRemaining, loadHintConversation } from "./hint-actions";
import { ProjectEditor } from "./project-editor";
import { StartForm } from "./start-form";
import { VersionView } from "./version-view";

export const metadata: Metadata = { title: "実装 | codeship" };
// ログイン中のユーザーのプロジェクトを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const actions = {
  saveProjectDraft,
  saveProjectVersion,
  restoreProjectVersion,
  publishProject,
  unpublishProject,
  refreshProjectLib,
  loadHintConversation,
  hintRemaining,
};

/**
 * 実装の前のフェーズで、まだレビューを受けていないものへの案内。注意を出すためだけなので、
 * 読めなくてもエディタは使えるよう、null にして記録だけ残す
 */
async function loadReviewFirstOrNull(userId: string): Promise<ReturnType<typeof reviewFirstLink>> {
  try {
    return reviewFirstLink((await loadMyDevelopment(userId)).statuses);
  } catch (e) {
    console.error("loadMyDevelopment failed", e);
    return null;
  }
}

/** 道すじを読む。読めなくても（guide.yaml の形の誤り）エディタは使えるよう、null にして記録だけ残す */
function loadGuideOrNull(id: TemplateId): ProjectGuide | null {
  try {
    return loadProjectGuide(id);
  } catch (e) {
    console.error("loadProjectGuide failed", e);
    return null;
  }
}

export default async function ProjectPage(props: { searchParams: Promise<{ version?: string | string[] }> }) {
  const { userId, profile } = await requireUser();
  if (profile.phase !== "development") redirect("/development/start");
  const { version: versionParam } = await props.searchParams;

  const supabase = await createSupabaseServerClient();
  const [project, reviewFirst] = await Promise.all([loadOwnProject(supabase, userId), loadReviewFirstOrNull(userId)]);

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
    body = <VersionView userId={userId} version={version} draftUpdatedAt={project.updated_at} />;
  } else {
    const versions = await listVersions(supabase, project.id);
    const host = configuredPublicAppHost();
    const publishedUrl = host && project.public_id ? publicProjectUrl(host, project.public_id) : null;
    // どのひな形から始めたかは保存していないので、中身から決める（guideTemplateOf）
    const template = guideTemplateOf(project.files);
    const guide = loadGuideOrNull(template);
    // シフト管理のひな形から始めた人の lib/ が古ければ、「部品を新しくする」ボタンを出す
    const libOutdated = template === "shift" && libUpdateNeeded(project.files, loadProjectTemplate("shift"));
    body = (
      <ProjectEditor
        userId={userId}
        initialFiles={project.files}
        initialUpdatedAt={project.updated_at}
        versions={versions}
        publishedVersionId={project.published_version_id}
        publishedUrl={publishedUrl}
        guide={guide}
        relatedTitles={relatedTitlesFor(guide, { assignment: getAssignment, lesson: getLesson })}
        actions={actions}
        libOutdated={libOutdated}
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
        {reviewFirst && (
          <p className="panel border-l-4 border-l-warn px-4 py-3">
            {reviewFirst.text}
            <br />
            <Link href={reviewFirst.href} className="text-link underline underline-offset-4">
              {reviewFirst.label}
            </Link>
          </p>
        )}
        {body}
      </main>
    </>
  );
}
