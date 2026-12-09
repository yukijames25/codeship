import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Nav } from "@/app/_components/nav";
import { requireUser } from "@/lib/auth";
import { getAssignment } from "@/lib/content/load";
import { getLesson } from "@/lib/content/lesson";
import { guideTemplateOf, relatedTitlesFor } from "@/lib/project/guide-links";
import { listVersions, loadOwnProject, loadVersion } from "@/lib/project/server";
import { loadProjectGuide, type ProjectGuide, type TemplateId } from "@/lib/project/templates";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  publishProject,
  restoreProjectVersion,
  saveProjectDraft,
  saveProjectVersion,
  unpublishProject,
} from "./actions";
import { askHint, hintRemaining, loadHintConversation } from "./hint-actions";
import { ProjectEditor } from "./project-editor";
import { StartForm } from "./start-form";
import { VersionView } from "./version-view";

export const metadata: Metadata = { title: "実装 | codeship" };
// ログイン中のユーザーのプロジェクトを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

// このページから呼ぶ Server Action（AI ヒント相談）の制限時間（Next の maxDuration はページ単位で、そのページの
// Server Action すべてに効く）。AI は作り直しも含めて全体で約45秒で打ち切り（HINT_TOTAL_BUDGET_MS）、残りを DB の読み書きに使う
export const maxDuration = 60;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const actions = {
  saveProjectDraft,
  saveProjectVersion,
  restoreProjectVersion,
  publishProject,
  unpublishProject,
  askHint,
  loadHintConversation,
  hintRemaining,
};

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
    // どのひな形から始めたかは保存していないので、中身から決める（guideTemplateOf）
    const guide = loadGuideOrNull(guideTemplateOf(project.files));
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
