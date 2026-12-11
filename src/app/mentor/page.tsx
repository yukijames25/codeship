import type { Metadata } from "next";
import Link from "next/link";
import { requireMentor } from "@/lib/auth";
import { loadAllAssignments, loadExtraAssignments } from "@/lib/content/load";
import { dateTimeInTokyo, tokyoDayStartIso } from "@/lib/dates";
import { getPhase } from "@/lib/content/phase";
import { remainingDaysLabel, type ArtifactRow, type ReviewRow } from "@/lib/development";
import { aiUsageLabel, daysSinceInTokyo, developmentStageLabel, summarizeLearner, todayAiUsage } from "@/lib/mentor";
import { MFA_MESSAGES } from "@/lib/mfa-messages";
import { sortAssignments, type SubmissionSummaryRow } from "@/lib/progress";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Nav } from "../_components/nav";

export const metadata: Metadata = { title: "進捗 | codeship" };
// ログイン中のユーザー（メンター）を見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

interface LearnerRow {
  id: string;
  display_name: string;
  start_date: string | null;
  target_end_date: string | null;
  phase: "basics" | "development";
}

type SubmissionRow = SubmissionSummaryRow & { user_id: string };

const PHASE_LABEL = { basics: "基礎期", development: "開発期" } as const;

type ArtifactMeta = Omit<ArtifactRow, "body"> & { user_id: string };
type ReviewMeta = Pick<ReviewRow, "id" | "artifact_id" | "phase" | "status" | "created_at"> & { user_id: string };

/** 最後の活動からこの日数たったら、目立たせる */
const QUIET_DAYS = 3;

export default async function MentorPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { profile } = await requireMentor();
  const { mfa } = await searchParams;
  const assignments = sortAssignments(loadAllAssignments());
  // 発展課題（任意）は「提出済み n / N」に入れず、考察の保留と最後の活動にだけ入れる（設計書 2026-12-11 D5・D9）
  const extras = loadExtraAssignments();
  const supabase = await createSupabaseServerClient();

  const [learnersRes, submissionsRes, stumblesRes, artifactsRes, reviewsRes, projectsRes, hintsRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, display_name, start_date, target_end_date, phase")
      .eq("role", "learner")
      .order("created_at", { ascending: true })
      .returns<LearnerRow[]>(),
    // 学習者全員の行を読むので、1 回で返る行の上限（1000）で数が切れないよう、ページに分けて最後まで読む。
    // ページの間で行が重ならないよう、created_at と id で並びを決める
    fetchAllRows((from, to) =>
      supabase
        .from("submissions")
        .select("user_id, assignment_id, score, max_score, status, created_at")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
        .returns<SubmissionRow[]>(),
    ),
    fetchAllRows((from, to) =>
      supabase
        .from("stumbles")
        .select("user_id, resolved")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
        .returns<{ user_id: string; resolved: boolean }[]>(),
    ),
    // 一覧では次のフェーズを出すだけなので、本文と結果は読まない
    fetchAllRows((from, to) =>
      supabase
        .from("phase_artifacts")
        .select("id, user_id, phase, created_at")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
        .returns<ArtifactMeta[]>(),
    ),
    fetchAllRows((from, to) =>
      supabase
        .from("artifact_reviews")
        .select("id, user_id, artifact_id, phase, status, created_at")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
        .returns<ReviewMeta[]>(),
    ),
    // 最後の活動を出すだけなので、ファイルの中身（files）は読まない。updated_at は自動保存と版の保存で新しくなる
    fetchAllRows((from, to) =>
      supabase
        .from("projects")
        .select("user_id, updated_at")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
        .returns<{ user_id: string; updated_at: string }[]>(),
    ),
    // 今日（日本時間）のヒント相談の質問だけ。作り直し（弾いた応答）は assistant なので数えない
    fetchAllRows((from, to) =>
      supabase
        .from("ai_messages")
        .select("user_id, created_at")
        .eq("role", "user")
        .gte("created_at", tokyoDayStartIso())
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
        .returns<{ user_id: string; created_at: string }[]>(),
    ),
  ]);
  const error =
    learnersRes.error ??
    submissionsRes.error ??
    stumblesRes.error ??
    artifactsRes.error ??
    reviewsRes.error ??
    projectsRes.error ??
    hintsRes.error;
  if (error) console.error("load mentor overview failed", error.code, error.message);

  const submissionsByUser = new Map<string, SubmissionRow[]>();
  for (const r of submissionsRes.data ?? []) {
    const list = submissionsByUser.get(r.user_id);
    if (list) list.push(r);
    else submissionsByUser.set(r.user_id, [r]);
  }
  const stumbleCounts = new Map<string, number>();
  // 一覧で見たいのは、まだ解決していないつまずきだけ
  for (const r of stumblesRes.data ?? []) {
    if (r.resolved) continue;
    stumbleCounts.set(r.user_id, (stumbleCounts.get(r.user_id) ?? 0) + 1);
  }

  const artifactsByUser = new Map<string, ArtifactRow[]>();
  for (const { user_id, ...a } of artifactsRes.data ?? []) {
    const list = artifactsByUser.get(user_id) ?? [];
    list.push({ ...a, body: "" });
    artifactsByUser.set(user_id, list);
  }
  const reviewsByUser = new Map<string, ReviewRow[]>();
  for (const { user_id, ...r } of reviewsRes.data ?? []) {
    const list = reviewsByUser.get(user_id) ?? [];
    list.push({ ...r, result: null, model: "" });
    reviewsByUser.set(user_id, list);
  }

  const hintTimesByUser = new Map<string, string[]>();
  for (const r of hintsRes.data ?? []) {
    const list = hintTimesByUser.get(r.user_id) ?? [];
    list.push(r.created_at);
    hintTimesByUser.set(r.user_id, list);
  }

  const projectUpdatedAt = new Map<string, string>();
  for (const p of projectsRes.data ?? []) {
    const prev = projectUpdatedAt.get(p.user_id);
    if (!prev || Date.parse(p.updated_at) > Date.parse(prev)) projectUpdatedAt.set(p.user_id, p.updated_at);
  }

  const now = new Date();
  const learners = (learnersRes.data ?? []).map((l) => ({
    ...l,
    summary: summarizeLearner(
      assignments,
      submissionsByUser.get(l.id) ?? [],
      stumbleCounts.get(l.id) ?? 0,
      {
        phase: l.phase,
        artifacts: artifactsByUser.get(l.id) ?? [],
        reviews: reviewsByUser.get(l.id) ?? [],
        projectUpdatedAt: projectUpdatedAt.get(l.id) ?? null,
      },
      extras,
    ),
    aiUsage: todayAiUsage(hintTimesByUser.get(l.id) ?? [], reviewsByUser.get(l.id) ?? []),
  }));

  return (
    <>
      <Nav profile={profile} width="wide" />
      <main className="page max-w-wide space-y-8">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h1 className="page-title">進捗</h1>
          <div className="flex flex-wrap gap-x-4">
            <Link href="/mentor/ai-check" className="meta text-link underline underline-offset-4">
              AI の接続を確かめる
            </Link>
            <Link href="/mentor/mfa" className="meta text-link underline underline-offset-4">
              {MFA_MESSAGES.settingsTitle}
            </Link>
          </div>
        </div>
        {mfa === "registered" && (
          <p role="status" className="panel px-4 py-3">
            {MFA_MESSAGES.backupHint}{" "}
            <Link href="/mentor/mfa" className="text-link underline underline-offset-4">
              {MFA_MESSAGES.backupTitle}
            </Link>
          </p>
        )}
        {error ? (
          <p role="alert" className="text-ng">
            学習者の情報を読み込めませんでした。時間をおいてもう一度お試しください
          </p>
        ) : learners.length === 0 ? (
          <p className="text-fg-muted">
            まだ学習者がいません。
            <Link href="/mentor/invite" className="text-link underline underline-offset-4">
              招待
            </Link>
            からリンクを作ってください
          </p>
        ) : (
          <div className="panel overflow-x-auto">
            <table className="w-full text-left">
              <thead className="hidden border-b border-line sm:table-header-group">
                <tr className="meta">
                  <th scope="col" className="px-4 py-2 font-normal">名前</th>
                  <th scope="col" className="px-4 py-2 font-normal">提出した課題</th>
                  <th scope="col" className="px-4 py-2 font-normal">最後の活動</th>
                  <th scope="col" className="px-4 py-2 font-normal">考察の保留</th>
                  <th scope="col" className="px-4 py-2 font-normal">未解決のつまずき</th>
                  <th scope="col" className="px-4 py-2 font-normal">目標日まで</th>
                  <th scope="col" className="px-4 py-2 font-normal">期</th>
                  <th scope="col" className="px-4 py-2 font-normal">今日の AI</th>
                </tr>
              </thead>
              <tbody className="block divide-y divide-line sm:table-row-group">
                {learners.map((l) => {
                  const quietDays =
                    l.summary.lastActivityAt === null ? null : daysSinceInTokyo(l.summary.lastActivityAt, now);
                  return (
                    <tr key={l.id} className="block px-4 py-3 sm:table-row sm:px-0 sm:py-0">
                      <th scope="row" className="block break-words font-bold sm:table-cell sm:px-4 sm:py-3">
                        <Link href={`/mentor/learners/${l.id}`} className="text-link underline underline-offset-4">
                          {l.display_name}
                        </Link>
                      </th>
                      <td className="block sm:table-cell sm:px-4 sm:py-3">
                        <span className="meta sm:hidden">提出した課題: </span>
                        {l.summary.submitted} / 全{l.summary.total}問
                      </td>
                      <td className="block sm:table-cell sm:px-4 sm:py-3">
                        <span className="meta sm:hidden">最後の活動: </span>
                        {l.summary.lastActivityAt === null || quietDays === null ? (
                          "まだ"
                        ) : (
                          <span className={quietDays >= QUIET_DAYS ? "text-warn" : undefined}>
                            {dateTimeInTokyo(l.summary.lastActivityAt)}
                            {quietDays <= 0 ? "（今日）" : `（${quietDays}日前）`}
                          </span>
                        )}
                      </td>
                      <td className="block sm:table-cell sm:px-4 sm:py-3">
                        <span className="meta sm:hidden">考察の保留: </span>
                        {l.summary.pendingCount}問
                      </td>
                      <td className="block sm:table-cell sm:px-4 sm:py-3">
                        <span className="meta sm:hidden">未解決のつまずき: </span>
                        {l.summary.stumbleCount}件
                      </td>
                      <td className="block sm:table-cell sm:px-4 sm:py-3">
                        <span className="meta sm:hidden">目標日まで: </span>
                        {remainingDaysLabel(l.target_end_date, now)}
                      </td>
                      <td className="block sm:table-cell sm:px-4 sm:py-3">
                        <span className="meta sm:hidden">期: </span>
                        {l.summary.phase === "basics"
                          ? PHASE_LABEL.basics
                          : developmentStageLabel(l.summary, (id) => getPhase(id).title)}
                        {l.summary.lastArtifactAt && (
                          <span className="meta block">成果物の最新 {dateTimeInTokyo(l.summary.lastArtifactAt)}</span>
                        )}
                      </td>
                      <td className="block sm:table-cell sm:px-4 sm:py-3">
                        <span className="meta sm:hidden">今日の AI: </span>
                        {aiUsageLabel(l.aiUsage)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {learners.length > 0 && !error ? (
          <p className="meta">
            「今日の AI」は日本時間の今日の回数です。AI の無料枠は全員で 1 日 約 200,000 トークンで、よく使う人は 1 人 1 日
            約 62,500 トークン使います（3 人ほどで尽きます。くわしくは docs/capacity.md）
          </p>
        ) : null}
      </main>
    </>
  );
}
