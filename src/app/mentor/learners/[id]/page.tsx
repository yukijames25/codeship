import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ResultView } from "@/app/assignments/[id]/result-view";
import { requireMentor } from "@/lib/auth";
import { loadAllAssignments } from "@/lib/content/load";
import { loadAllLessons } from "@/lib/content/lesson";
import { buildCourse } from "@/lib/course";
import { dateTimeInTokyo } from "@/lib/dates";
import { loadRecentErrors } from "@/lib/error-log";
import { phaseStatuses, type ArtifactRow, type ReviewRow } from "@/lib/development";
import {
  countAiReflection,
  draftToShow,
  isUuid,
  learnerAccount,
  showJudgeForm,
  type DraftRow,
  type LearnerAccount,
} from "@/lib/mentor";
import {
  sortAssignments,
  summarizeProgress,
  type SubmissionSummaryRow,
} from "@/lib/progress";
import { dayHeading, judgmentText, progressLabel, scoreLabel } from "@/lib/screen-text";
import {
  HISTORY_COLUMNS,
  HISTORY_LIMIT,
  toSubmissionSummary,
  type SubmissionHistoryRow,
} from "@/lib/submissions/history";
import type { ProjectFiles } from "@/lib/project/files";
import {
  listVersions,
  loadOwnProject,
  loadVersion,
  type ProjectRow,
  type VersionSummary,
} from "@/lib/project/server";
import { configuredPublicAppHost, publicProjectUrl } from "@/lib/project/public-host";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Nav } from "../../../_components/nav";
import { CodeShown } from "./code-shown";
import { DevelopmentSection } from "./development-section";
import { ErrorLogSection } from "./error-log-section";
import {
  groupHintLog,
  HINT_LOG_LIMIT,
  HINT_MESSAGE_LIMIT,
  type HintConversation,
  type HintConversationRow,
  type HintMessageRow,
} from "./hint-log";
import { HintLogSection } from "./hint-log-section";
import { JudgeForm } from "./judge-form";
import { ProfileForm } from "./profile-form";
import { ProjectSection } from "./project-section";
import { RecoveryLinkForm } from "./recovery-link-form";
import { MentorTargetDateHistory } from "./target-date-history";
import type { TargetDateChange } from "@/app/target-date/target-date-section";

export const metadata: Metadata = { title: "学習者の進捗 | codeship" };
// ログイン中のユーザー（メンター）を見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

interface LearnerRow {
  display_name: string;
  role: "learner" | "mentor";
  purpose: "job_hunting" | "other";
  start_date: string | null;
  target_end_date: string | null;
  phase: "basics" | "development";
}

type SubmissionRow = SubmissionHistoryRow &
  SubmissionSummaryRow & {
    reflection: string;
    html: string;
    css: string;
    js: string;
  };

interface StumbleRow {
  id: string;
  occurred_on: string;
  title: string;
  what_happened: string;
  what_tried: string;
  external_ai: string;
  resolution: string;
  resolved: boolean;
}

// StumbleItem（編集ボタンつき）と同じ見出しの文
const STUMBLE_DETAILS: { key: keyof StumbleRow; label: string }[] = [
  { key: "what_happened", label: "何が起きた？" },
  { key: "what_tried", label: "何を試した？" },
  { key: "external_ai", label: "ChatGPT など外部のAIに聞いたこと" },
  { key: "resolution", label: "どう解決した？" },
];

function ymd(s: string | null): string {
  return s ? s.replaceAll("-", "/") : "未設定";
}

export default async function LearnerPage(props: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await props.params;
  // 確認コードのあとにこのページへ戻れるよう、自分のパスを渡す（safeMfaNext が外への道を消す）
  const { profile } = await requireMentor(`/mentor/learners/${encodeURIComponent(id)}`);
  if (!isUuid(id)) notFound();

  const supabase = await createSupabaseServerClient();
  const { data: learner, error: learnerError } = await supabase
    .from("profiles")
    .select("display_name, role, purpose, start_date, target_end_date, phase")
    .eq("id", id)
    .maybeSingle<LearnerRow>();
  if (learnerError)
    throw new Error(`学習者を読めませんでした: ${learnerError.message}`);
  if (!learner || learner.role !== "learner") notFound();

  // 登録のメールと招待の状態（auth は service role でしか読めない）。読めなければこの欄だけ出さない
  let account: LearnerAccount | null = null;
  try {
    const { data, error } = await createSupabaseAdminClient().auth.admin.getUserById(id);
    if (error) console.error("load account failed", error.status, error.code);
    else if (data.user) account = learnerAccount(data.user);
  } catch (e) {
    console.error("load account failed", e instanceof Error ? e.name : typeof e);
  }

  const [subsRes, stumblesRes, artifactsRes, reviewsRes, draftsRes, targetDateRes] = await Promise.all([
    supabase
      .from("submissions")
      .select(`${HISTORY_COLUMNS}, assignment_id, reflection, html, css, js`)
      .eq("user_id", id)
      .order("created_at", { ascending: false })
      .returns<SubmissionRow[]>(),
    supabase
      .from("stumbles")
      .select(
        "id, occurred_on, title, what_happened, what_tried, external_ai, resolution, resolved",
      )
      .eq("user_id", id)
      .order("occurred_on", { ascending: false })
      .order("created_at", { ascending: false })
      .returns<StumbleRow[]>(),
    supabase
      .from("phase_artifacts")
      .select("id, phase, body, created_at")
      .eq("user_id", id)
      .eq("app_no", 1)
      .order("created_at", { ascending: true })
      .returns<ArtifactRow[]>(),
    supabase
      .from("artifact_reviews")
      .select("id, artifact_id, phase, status, result, model, created_at")
      .eq("user_id", id)
      .eq("app_no", 1)
      .order("created_at", { ascending: true })
      .returns<ReviewRow[]>(),
    // 提出前の書きかけ（メンターは RLS で読める）
    supabase
      .from("drafts")
      .select("assignment_id, html, css, js, updated_at")
      .eq("user_id", id)
      .returns<DraftRow[]>(),
    // 終了日を延ばした記録（メンターは RLS で読める）。全部を新しい順に
    supabase
      .from("target_date_changes")
      .select("id, old_date, new_date, reason, created_at")
      .eq("user_id", id)
      .order("created_at", { ascending: false })
      .returns<TargetDateChange[]>(),
  ]);
  if (subsRes.error)
    throw new Error(`提出を読めませんでした: ${subsRes.error.message}`);
  if (stumblesRes.error)
    console.error(
      "load stumbles failed",
      stumblesRes.error.code,
      stumblesRes.error.message,
    );

  const assignments = sortAssignments(loadAllAssignments());
  const course = buildCourse(assignments, loadAllLessons());
  const rows = subsRes.data ?? [];
  const { byId } = summarizeProgress(assignments, rows);
  const subsByAssignment = new Map<string, SubmissionRow[]>();
  for (const r of rows) {
    const list = subsByAssignment.get(r.assignment_id);
    if (list) list.push(r);
    else subsByAssignment.set(r.assignment_id, [r]);
  }
  // 課題ごとの最新の提出（rows は新しい順）から、AI が ✗ にした考察を数える（設計書 §11）
  const aiCounts = countAiReflection(
    assignments.flatMap((a) => {
      const latest = subsByAssignment.get(a.id)?.[0];
      return latest ? [toSubmissionSummary(latest).judgments] : [];
    }),
  );
  const stumbles = stumblesRes.data ?? [];
  // 書きかけは読めなくても他の画面は出す（書きかけを出さないだけ）
  if (draftsRes.error)
    console.error("load drafts failed", draftsRes.error.code, draftsRes.error.message);
  const draftsByAssignment = new Map<string, DraftRow>();
  for (const d of draftsRes.data ?? []) draftsByAssignment.set(d.assignment_id, d);
  // 延ばした記録は読めなくても他の画面は出す
  if (targetDateRes.error)
    console.error("load target_date_changes failed", targetDateRes.error.code, targetDateRes.error.message);
  const devError = artifactsRes.error ?? reviewsRes.error;
  if (devError)
    console.error("load development failed", devError.code, devError.message);
  const statuses = phaseStatuses(artifactsRes.data ?? [], reviewsRes.data ?? []);

  // プロジェクト（メンターは RLS で読める）。読めなくても他の画面は出す
  let project: ProjectRow | null = null;
  let versions: VersionSummary[] = [];
  let latestFiles: ProjectFiles | null = null;
  let projectError = false;
  try {
    project = await loadOwnProject(supabase, id);
    if (project) {
      versions = await listVersions(supabase, project.id);
      const latest = versions[0] ? await loadVersion(supabase, versions[0].id) : null;
      latestFiles = latest && latest.project_id === project.id ? latest.files : null;
    }
  } catch (e) {
    projectError = true;
    console.error("load project failed", e);
  }
  // AI ヒント相談ログ（メンターは RLS で読める）。読めなくても他の画面は出す
  let hintLog: HintConversation[] = [];
  let hintError = false;
  let hintTruncated = false;
  let hintOlder = false;
  {
    const convRes = await supabase
      .from("ai_conversations")
      .select("id, created_at, project_id")
      .eq("user_id", id)
      .order("created_at", { ascending: false })
      // 1 件多く読み、もっと古い会話があるかを知る（あればメンターに伝える）
      .limit(HINT_LOG_LIMIT + 1)
      .returns<HintConversationRow[]>();
    const fetched = convRes.data ?? [];
    hintOlder = fetched.length > HINT_LOG_LIMIT;
    const convs = fetched.slice(0, HINT_LOG_LIMIT);
    let msgs: HintMessageRow[] = [];
    let msgError = null;
    if (!convRes.error && convs.length > 0) {
      const msgRes = await supabase
        .from("ai_messages")
        .select("id, conversation_id, role, body, rejected, created_at")
        .in(
          "conversation_id",
          convs.map((c) => c.id),
        )
        .order("created_at", { ascending: false })
        .limit(HINT_MESSAGE_LIMIT)
        .returns<HintMessageRow[]>();
      msgs = msgRes.data ?? [];
      hintTruncated = msgs.length >= HINT_MESSAGE_LIMIT;
      msgError = msgRes.error;
    }
    const err = convRes.error ?? msgError;
    if (err) {
      hintError = true;
      console.error("load hint log failed", err.code, err.message);
    } else {
      hintLog = groupHintLog(convs, msgs);
    }
  }
  // 最近のエラー（メンターは RLS で読める）。テーブルをまだ作っていない・読めないときは空で、欄を出さない
  const recentErrors = await loadRecentErrors(supabase, id);
  const host = configuredPublicAppHost();
  const publishedUrl = host && project?.public_id ? publicProjectUrl(host, project.public_id) : null;

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-page space-y-12">
        <header className="space-y-2">
          <p>
            <Link
              href="/mentor"
              className="text-link underline underline-offset-4"
            >
              一覧へ戻る
            </Link>
          </p>
          <h1 className="page-title break-words">
            {learner.display_name}さんの進捗
          </h1>
          <p className="meta">
            開始日 {ymd(learner.start_date)} ・ 目標の終了日{" "}
            {ymd(learner.target_end_date)} ・ 目的{" "}
            {learner.purpose === "job_hunting" ? "就活" : "その他"}
          </p>
          {account && (
            <div className="space-y-2">
              <p className="meta break-words">
                {"メール "}
                {account.email ?? "（なし）"}
                {" ・ 招待 "}
                {account.accepted ? (
                  <>
                    {"承諾済み"}
                    {account.lastSignInAt && (
                      <>
                        {"（最後のログイン "}
                        <time dateTime={account.lastSignInAt}>{dateTimeInTokyo(account.lastSignInAt)}</time>
                        {"）"}
                      </>
                    )}
                  </>
                ) : (
                  "未承諾（招待リンクをまだ開いていません）"
                )}
              </p>
              {account.accepted ? (
                <RecoveryLinkForm learnerId={id} />
              ) : (
                <p className="meta">
                  {"招待リンクの期限が切れたら、"}
                  <Link href="/mentor/invite" className="text-link underline underline-offset-4">
                    招待の画面
                  </Link>
                  {"で同じメールアドレスからもう一度招待してください。"}
                </p>
              )}
            </div>
          )}
          <p className="meta">
            {`AI が ✗ にした考察 ${aiCounts.aiViolatedCount} 件（うち保存庫に無い間違い ${aiCounts.aiUnknownCount} 件）`}
          </p>
          <MentorTargetDateHistory
            history={targetDateRes.data ?? []}
            error={Boolean(targetDateRes.error)}
          />
          <ProfileForm
            learnerId={id}
            purpose={learner.purpose}
            startDate={learner.start_date}
            targetEndDate={learner.target_end_date}
          />
        </header>

        <section aria-labelledby="assignments">
          <h2 id="assignments" className="section-title">
            課題
          </h2>
          <div className="space-y-8">
            {course.map(({ day, items }) => {
              const dayAssignments = items.flatMap((i) =>
                i.kind === "assignment" ? [i.assignment] : [],
              );
              if (dayAssignments.length === 0) return null;
              return (
                <section key={day} aria-labelledby={`day-${day}`}>
                  <h3 id={`day-${day}`} className="mb-2 font-bold">
                    {dayHeading(day, "course")}
                  </h3>
                  <ul className="panel divide-y divide-line">
                    {dayAssignments.map((a) => {
                      const all = subsByAssignment.get(a.id) ?? [];
                      const subs = all.slice(0, HISTORY_LIMIT);
                      const draft = draftToShow(
                        draftsByAssignment.get(a.id),
                        all[0]?.created_at,
                      );
                      return (
                        <li key={a.id} className="px-4 py-3">
                          <details>
                            <summary className="flex cursor-pointer flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                              <span className="font-bold break-words">
                                {a.title}
                              </span>
                              <span className="meta shrink-0">
                                {progressLabel(byId[a.id])}
                              </span>
                            </summary>
                            {draft && (
                              <div className="mt-3 space-y-3">
                                <p className="meta">
                                  {"書きかけ（最終更新 "}
                                  <time dateTime={draft.updated_at}>
                                    {dateTimeInTokyo(draft.updated_at)}
                                  </time>
                                  {"）"}
                                </p>
                                <CodeShown
                                  html={draft.html}
                                  css={draft.css}
                                  js={draft.js}
                                />
                              </div>
                            )}
                            {subs.length === 0 ? (
                              <p className="mt-3 text-fg-muted">
                                まだ提出がありません。
                              </p>
                            ) : (
                              <>
                                {all.length > subs.length && (
                                  <p className="mt-3 text-warn">
                                    新しい{HISTORY_LIMIT}
                                    回だけを出しています（全{all.length}回）
                                  </p>
                                )}
                                <ol className="mt-4 space-y-8">
                                  {subs.map((s) => {
                                    const summary = toSubmissionSummary(s);
                                    return (
                                      <li key={s.id} className="space-y-3">
                                        <p className="meta">
                                          <time dateTime={s.created_at}>
                                            {dateTimeInTokyo(s.created_at)}
                                          </time>
                                          {" ・ "}
                                          {scoreLabel(summary)}
                                        </p>
                                        <ResultView result={summary} viewer="mentor" />
                                        <div>
                                          <h4 className="meta">考察</h4>
                                          <p className="whitespace-pre-wrap break-words">
                                            {s.reflection || "（なし）"}
                                          </p>
                                        </div>
                                        {summary.judgments
                                          .filter(showJudgeForm)
                                          .map((j) => (
                                            <JudgeForm
                                              key={j.criterionId}
                                              submissionId={s.id}
                                              criterionId={j.criterionId}
                                              text={judgmentText(j)}
                                              current={{
                                                status: j.status,
                                                by: j.by,
                                                note: j.note,
                                                mentorNote: j.mentorNote,
                                                aiVerdict: j.aiVerdict,
                                                aiMistakeId: j.aiMistakeId,
                                                aiUnknown: j.aiUnknown,
                                                aiNoteReplaced: j.aiNoteReplaced,
                                                aiCopiedFrom: j.aiCopiedFrom,
                                              }}
                                            />
                                          ))}
                                        <CodeShown
                                          html={s.html}
                                          css={s.css}
                                          js={s.js}
                                        />
                                      </li>
                                    );
                                  })}
                                </ol>
                              </>
                            )}
                          </details>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="development">
          <h2 id="development" className="section-title">
            開発期
          </h2>
          {devError ? (
            <p role="alert" className="text-ng">
              開発期の記録を読み込めませんでした。時間をおいてもう一度お試しください
            </p>
          ) : learner.phase === "basics" ? (
            <p className="text-fg-muted">まだ基礎期です</p>
          ) : (
            <DevelopmentSection
              statuses={statuses}
              artifacts={artifactsRes.data ?? []}
              reviews={reviewsRes.data ?? []}
            />
          )}
        </section>

        <section aria-labelledby="project">
          <h2 id="project" className="section-title">
            プロジェクト
          </h2>
          {projectError ? (
            <p role="alert" className="text-ng">
              プロジェクトを読み込めませんでした。時間をおいてもう一度お試しください
            </p>
          ) : (
            <ProjectSection
              project={project}
              versions={versions}
              latestFiles={latestFiles}
              workingFiles={project?.files ?? null}
              workingUpdatedAt={project?.updated_at ?? null}
              publishedUrl={publishedUrl}
              publishedVersionId={project?.published_version_id ?? null}
              learnerId={id}
            />
          )}
        </section>

        <section aria-labelledby="hint-log">
          <h2 id="hint-log" className="section-title">
            AI への相談ログ
          </h2>
          {hintError ? (
            <p role="alert" className="text-ng">
              相談ログを読み込めませんでした。時間をおいてもう一度お試しください
            </p>
          ) : (
            <HintLogSection log={hintLog} truncated={hintTruncated} olderConversations={hintOlder} />
          )}
        </section>

        <ErrorLogSection rows={recentErrors} />

        <section aria-labelledby="stumbles">
          <h2 id="stumbles" className="section-title">
            つまずき記録
          </h2>
          {stumblesRes.error ? (
            <p role="alert" className="text-ng">
              記録を読み込めませんでした。時間をおいてもう一度お試しください
            </p>
          ) : stumbles.length === 0 ? (
            <p className="text-fg-muted">まだ記録がありません。</p>
          ) : (
            <ul className="panel divide-y divide-line">
              {stumbles.map((s) => (
                <li key={s.id} className="px-4 py-3">
                  <details>
                    <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1">
                      <time dateTime={s.occurred_on} className="meta">
                        {s.occurred_on.replaceAll("-", "/")}
                      </time>
                      <span className="font-bold break-words min-w-0">
                        {s.title}
                      </span>
                      {!s.resolved && (
                        <span className="rounded border border-warn px-1.5 text-sm text-warn">
                          未解決
                        </span>
                      )}
                    </summary>
                    <dl className="mt-4 space-y-3">
                      {STUMBLE_DETAILS.map(({ key, label }) => (
                        <div key={key}>
                          <dt className="meta">{label}</dt>
                          <dd className="whitespace-pre-wrap break-words">
                            {String(s[key]) || "（なし）"}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
