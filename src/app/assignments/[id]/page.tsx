import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CodeBlock } from "@/app/_components/code-block";
import { InlineCodeText } from "@/app/_components/inline-code-text";
import ReactMarkdown from "react-markdown";
import { requireUser } from "@/lib/auth";
import { getAssignment, loadAllAssignments, loadExtraAssignments } from "@/lib/content/load";
import { probesFor } from "@/lib/grading/probes";
import { getLesson, loadAllLessons } from "@/lib/content/lesson";
import {
  buildCourse,
  extraRecommendLabel,
  nextAfterAssignment,
  nextAfterExtra,
  nextLinkFor,
  writeInLabel,
  writeTabsOf,
} from "@/lib/course";
import {
  HISTORY_COLUMNS,
  HISTORY_LIMIT,
  toSubmissionSummary,
  type SubmissionHistoryRow,
} from "@/lib/submissions/history";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { EXTRA_HEADING } from "../../_components/extra-assignments";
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
// 文字・行間は解説と同じ globals.css の prose-ja
const markdownClass = "prose-ja";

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
  const isExtra = assignment.track === "extra";
  // 採点結果の下の「次へ」。最後の課題なら、課題一覧ではなくホームへ案内する。
  // 発展課題は必須の流れに入れず、次の発展課題（無ければ課題一覧）へ（設計書 2026-12-11 D4）
  const nextItem = isExtra
    ? nextAfterExtra(loadExtraAssignments(), assignment.id)
    : nextAfterAssignment(buildCourse(loadAllAssignments(), loadAllLessons()), assignment.id);
  const next = nextItem || isExtra ? nextLinkFor(nextItem) : { href: "/", label: "ホームへ" };
  const { starter } = assignment;
  const initialFiles = draft
    ? { html: draft.html ?? "", css: draft.css ?? "", js: draft.js ?? "" }
    : { html: starter.html, css: starter.css, js: starter.js };

  return (
    <>
      <Nav profile={profile} width="wide" />
      <main className="page max-w-wide space-y-8">
        <div>
          <p className="meta mb-4">
            <Link href="/assignments" className="text-link underline underline-offset-4">
              課題の一覧へ戻る
            </Link>
            {/* 件数は出さない: 提出するとこのページの中で履歴が増え、サーバーで出した件数が古くなるため */}
            <span aria-hidden className="mx-2">
              ／
            </span>
            <a href="#history-heading" className="text-link underline underline-offset-4">
              提出履歴を見る
            </a>
          </p>
          {isExtra ? (
            <p className="meta flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="rounded border border-line px-1.5 text-sm">{EXTRA_HEADING}</span>
              <span>{extraRecommendLabel(assignment)}</span>
              {lesson && (
                <Link href={`/lessons/${lesson.id}`} className="text-link underline underline-offset-4">
                  解説『{lesson.title}』を読む
                </Link>
              )}
            </p>
          ) : (
            <p className="meta">{assignment.day}日目の目安</p>
          )}
          <h1 className="page-title">{assignment.title}</h1>
        </div>

        {/* 解説 day0-how-to-use の「画面の上に『書く場所…』が出ます」と合わせて、タイトルのすぐ下に出す */}
        <p className="panel border-l-4 border-l-highlight px-4 py-3">
          <span className="block font-bold text-highlight">書く場所: {writeInLabel(writeTabsOf(assignment))}</span>
          {lesson && (
            <Link href={`/lessons/${lesson.id}`} className="text-link underline">
              わからなくなったら → 解説『{lesson.title}』を読み直す
            </Link>
          )}
        </p>

        <div className="grid gap-8 lg:grid-cols-2">
          <section aria-labelledby="statement-heading">
            <h2 id="statement-heading" className="section-title">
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
            <h2 id="criteria-heading" className="section-title">
              採点基準（{assignment.points}点満点）
            </h2>
            <ul className="panel divide-y divide-line">
              {assignment.criteria.map((c) => (
                <li key={c.id} className="px-4 py-2">
                  <InlineCodeText text={c.condition} />　-{c.deduct}点
                </li>
              ))}
            </ul>
          </section>
        </div>

        <SubmissionArea
          renderId={crypto.randomUUID()}
          assignmentId={assignment.id}
          userId={userId}
          reflectionPrompt={assignment.reflectionPrompt}
          initialFiles={initialFiles}
          initialReflection={draft?.reflection ?? ""}
          initialSavedAt={draft?.updated_at ?? null}
          initialTab={assignment.writeIn}
          probes={probesFor(assignment)}
          runSteps={assignment.runSteps ?? null}
          hasAiCriterion={assignment.criteria.some((c) => c.check.type === "ai")}
          initialHistory={history}
          historyError={historyError !== null}
          next={next}
        />
      </main>
    </>
  );
}
