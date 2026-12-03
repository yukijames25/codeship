import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { requireUser } from "@/lib/auth";
import { getAssignment } from "@/lib/content/load";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Nav } from "../../_components/nav";
import { Workspace } from "./workspace";

// ログイン中のユーザーの下書きを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await props.params;
  const assignment = getAssignment(id);
  return { title: `${assignment?.title ?? "課題"} | codeship` };
}

interface DraftRow {
  html: string | null;
  css: string | null;
  js: string | null;
  reflection: string | null;
  updated_at: string;
}

// 課題文の Markdown 用。生の HTML は描画しない（react-markdown の既定どおりエスケープ。rehype-raw は使わない）
const markdownClass =
  "space-y-3 [&_code]:rounded [&_code]:bg-gray-100 [&_code]:px-1 [&_code]:font-mono [&_ol]:list-decimal [&_ol]:pl-6 [&_pre]:overflow-auto [&_pre]:rounded [&_pre]:bg-gray-100 [&_pre]:p-2 [&_ul]:list-disc [&_ul]:pl-6 [&_a]:underline";

export default async function AssignmentPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { userId, profile } = await requireUser();
  const assignment = getAssignment(id);
  if (!assignment) notFound();

  const supabase = await createSupabaseServerClient();
  const { data: draft, error } = await supabase
    .from("drafts")
    .select("html, css, js, reflection, updated_at")
    .eq("user_id", userId)
    .eq("assignment_id", assignment.id)
    .maybeSingle<DraftRow>();
  // 読めないまま初期コードで始めると、自動保存で下書きを上書きしてしまうので止める
  if (error) throw new Error(`下書きを読めませんでした: ${error.message}`);

  const { starter } = assignment;
  const initialFiles = draft
    ? { html: draft.html ?? "", css: draft.css ?? "", js: draft.js ?? "" }
    : { html: starter.html, css: starter.css, js: starter.js };

  return (
    <>
      <Nav profile={profile} />
      <main className="mx-auto w-full max-w-7xl space-y-8 p-4 sm:p-8">
        <div>
          <p className="mb-1 text-sm">
            <Link href="/assignments" className="underline">
              課題の一覧へ戻る
            </Link>
          </p>
          <p className="text-sm text-gray-600">{assignment.day}日目の目安</p>
          <h1 className="text-2xl font-bold">{assignment.title}</h1>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="statement-heading">
            <h2 id="statement-heading" className="mb-2 text-lg font-bold">
              課題
            </h2>
            <div className={markdownClass}>
              <ReactMarkdown>{assignment.statement}</ReactMarkdown>
            </div>
          </section>

          <section aria-labelledby="criteria-heading">
            <h2 id="criteria-heading" className="mb-2 text-lg font-bold">
              採点基準（{assignment.points}点満点）
            </h2>
            <ul className="divide-y divide-gray-200 rounded border border-gray-300">
              {assignment.criteria.map((c) => (
                <li key={c.id} className="px-3 py-2">
                  {c.condition}　-{c.deduct}点
                </li>
              ))}
            </ul>
          </section>
        </div>

        <Workspace
          assignmentId={assignment.id}
          reflectionPrompt={assignment.reflectionPrompt}
          initialFiles={initialFiles}
          initialReflection={draft?.reflection ?? ""}
          initialSavedAt={draft?.updated_at ?? null}
        />
      </main>
    </>
  );
}
