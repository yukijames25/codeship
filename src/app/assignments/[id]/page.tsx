import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CodeBlock } from "@/app/_components/code-block";
import ReactMarkdown from "react-markdown";
import { requireUser } from "@/lib/auth";
import { getAssignment } from "@/lib/content/load";
import { getLesson } from "@/lib/content/lesson";
import { writeInLabel } from "@/lib/course";
import {
  HISTORY_COLUMNS,
  HISTORY_LIMIT,
  toSubmissionSummary,
  type SubmissionHistoryRow,
} from "@/lib/submissions/history";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Nav } from "../../_components/nav";
import { SubmissionArea } from "./submission-area";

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
  "space-y-3 [&_code]:rounded [&_:not(pre)>code]:bg-surface-line [&_:not(pre)>code]:text-fg [&_:not(pre)>code]:px-1 [&_code]:font-mono [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&_a]:text-link [&_a]:underline";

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

  // 自分の提出履歴（新しい順）。RLS でも自分の行だけになるが、メンターは全員分を読めるので user_id で絞る
  const { data: historyRows, error: historyError } = await supabase
    .from("submissions")
    .select(HISTORY_COLUMNS)
    .eq("user_id", userId)
    .eq("assignment_id", assignment.id)
    .order("created_at", { ascending: false })
    .limit(HISTORY_LIMIT)
    .overrideTypes<SubmissionHistoryRow[], { merge: false }>();
  // 履歴が読めなくても、エディタと提出は使えるようにする
  if (historyError) console.error("submission history failed", historyError.code, historyError.message);
  const history = (historyRows ?? []).map(toSubmissionSummary);

  const lesson = getLesson(assignment.lesson);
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
            <Link href="/assignments" className="text-link underline">
              課題の一覧へ戻る
            </Link>
          </p>
          <p className="text-sm text-fg-muted">{assignment.day}日目の目安</p>
          <h1 className="text-2xl font-bold">{assignment.title}</h1>
        </div>

        {/* 解説 day0-how-to-use の「画面の上に『書く場所…』が出ます」と合わせて、タイトルのすぐ下に出す */}
        <p className="rounded border border-line border-l-4 border-l-highlight bg-surface-raised p-3">
          <span className="block font-bold text-highlight">書く場所: {writeInLabel(assignment.writeIn)}</span>
          {lesson && (
            <Link href={`/lessons/${lesson.id}`} className="text-link underline">
              わからなくなったら → 解説『{lesson.title}』を読み直す
            </Link>
          )}
        </p>

        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="statement-heading">
            <h2 id="statement-heading" className="mb-2 text-lg font-bold">
              課題
            </h2>
            <div className={markdownClass}>
              <ReactMarkdown
                components={{
                  pre({ node, children }) {
                    const code = node?.children[0];
                    if (code?.type === "element" && code.tagName === "code") {
                      const className = code.properties?.className;
                      const cls = Array.isArray(className) ? String(className[0] ?? "") : "";
                      const lang = cls.startsWith("language-") ? cls.slice("language-".length) : "";
                      const text = code.children.map((c) => (c.type === "text" ? c.value : "")).join("");
                      return <CodeBlock lang={lang} code={text} />;
                    }
                    return <pre>{children}</pre>;
                  },
                }}
              >
                {assignment.statement}
              </ReactMarkdown>
            </div>
          </section>

          <section aria-labelledby="criteria-heading">
            <h2 id="criteria-heading" className="mb-2 text-lg font-bold">
              採点基準（{assignment.points}点満点）
            </h2>
            <ul className="divide-y divide-line rounded border border-line bg-surface-raised">
              {assignment.criteria.map((c) => (
                <li key={c.id} className="px-3 py-2">
                  {c.condition}　-{c.deduct}点
                </li>
              ))}
            </ul>
          </section>
        </div>

        <SubmissionArea
          renderId={crypto.randomUUID()}
          assignmentId={assignment.id}
          reflectionPrompt={assignment.reflectionPrompt}
          initialFiles={initialFiles}
          initialReflection={draft?.reflection ?? ""}
          initialSavedAt={draft?.updated_at ?? null}
          initialTab={assignment.writeIn}
          initialHistory={history}
          historyError={historyError !== null}
        />
      </main>
    </>
  );
}
