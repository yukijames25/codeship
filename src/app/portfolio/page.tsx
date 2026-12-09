import type { Metadata } from "next";
import { redirect } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { requireUser } from "@/lib/auth";
import { APP_NO } from "@/lib/development";
import {
  buildPortfolioMarkdown,
  latestArtifacts,
  NOT_WRITTEN,
  STUMBLE_FIELDS,
  versionSummary,
  type PortfolioArtifact,
  type PortfolioData,
  type PortfolioStumble,
} from "@/lib/portfolio";
import { listVersions, loadOwnProject } from "@/lib/project/server";
import { configuredPublicAppHost, publicProjectUrl } from "@/lib/project/public-host";
import { progressLabel } from "@/lib/screen-text";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Nav } from "../_components/nav";
import { loadMyProgress } from "../_components/load-progress";
import { ExportButton } from "./export-button";

export const metadata: Metadata = { title: "ポートフォリオ | codeship" };
// ログイン中のユーザーを見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

interface StumbleRow {
  occurred_on: string;
  title: string;
  what_happened: string;
  what_tried: string;
  external_ai: string;
  resolution: string;
  resolved: boolean;
}

/** 自分の成果物・つまずき・プロジェクト・版を読む。メンターは RLS で全員分を読めるので、user_id で自分の行に絞る。 */
async function loadPortfolio(userId: string, displayName: string): Promise<PortfolioData> {
  const supabase = await createSupabaseServerClient();
  const [artifacts, stumbles, project, progress] = await Promise.all([
    supabase
      .from("phase_artifacts")
      .select("phase, body, created_at")
      .eq("user_id", userId)
      .eq("app_no", APP_NO)
      .order("created_at", { ascending: false })
      .returns<PortfolioArtifact[]>(),
    supabase
      .from("stumbles")
      .select("occurred_on, title, what_happened, what_tried, external_ai, resolution, resolved")
      .eq("user_id", userId)
      .order("occurred_on", { ascending: false })
      .order("created_at", { ascending: false })
      .returns<StumbleRow[]>(),
    loadOwnProject(supabase, userId),
    loadMyProgress(userId),
  ]);
  if (artifacts.error) throw new Error(`成果物を読めませんでした: ${artifacts.error.message}`);
  if (stumbles.error) throw new Error(`つまずき記録を読めませんでした: ${stumbles.error.message}`);
  const versions = project ? await listVersions(supabase, project.id) : [];
  const host = configuredPublicAppHost();

  return {
    displayName,
    artifacts: artifacts.data ?? [],
    stumbles: (stumbles.data ?? []).map(
      (r): PortfolioStumble => ({
        occurredOn: r.occurred_on,
        title: r.title,
        whatHappened: r.what_happened,
        whatTried: r.what_tried,
        externalAi: r.external_ai,
        resolution: r.resolution,
        resolved: r.resolved,
      }),
    ),
    scores: progress.assignments.map((a) => {
      const p = progress.byId[a.id];
      return {
        day: a.day,
        title: a.title,
        bestScore: p.bestScore,
        maxScore: p.maxScore,
        latestStatus: p.latestStatus,
        attempts: p.attempts,
      };
    }),
    publicUrl: host && project?.public_id ? publicProjectUrl(host, project.public_id) : null,
    versionDates: versions.map((v) => v.created_at),
    now: new Date(),
  };
}

/** 数字の例。0 の数は例にしても伝わらないので、そのときは一般的な例にする */
function numberExample(versionCount: number, stumbleCount: number): string {
  const parts = [
    versionCount > 0 ? `版を${versionCount}回保存した` : "版を何回保存した",
    stumbleCount > 0 ? `つまずきを${stumbleCount}件記録した` : "つまずきを何件記録した",
    "何日で公開した",
  ];
  return `${parts.join("、")}。`;
}

/** 就活の学習者向け: 面接で何を話すと伝わるか */
function JobHuntingGuide({ versionCount, stumbleCount }: { versionCount: number; stumbleCount: number }) {
  return (
    <section aria-labelledby="job-hunting" className="panel space-y-3 px-4 py-4 print:hidden">
      <h2 id="job-hunting" className="text-base font-bold">
        面接で話すときのコツ
      </h2>
      <ul className="list-disc space-y-2 pl-5">
        <li>
          <span className="font-bold">課題→工夫→結果</span>
          の順に話します。何に困っていたか、どう考えて何をしたか、その結果どうなったか。企画と振り返りが材料になります。
        </li>
        <li>
          <span className="font-bold">数字</span>
          を入れます。例: {numberExample(versionCount, stumbleCount)}
        </li>
        <li>
          <span className="font-bold">AI の使い方を正直に</span>
          話します。どこで AI に相談し、どこを自分で考えて書いたか。つまずき記録に残した内容がそのまま使えます。
        </li>
      </ul>
    </section>
  );
}

export default async function PortfolioPage() {
  const { userId, profile } = await requireUser();
  // ほかの開発期の画面と同じく、基礎期の学習者は開発期の入口へ
  if (profile.phase !== "development") redirect("/development/start");
  const data = await loadPortfolio(userId, profile.displayName);
  const phases = latestArtifacts(data.artifacts);
  const versions = versionSummary(data.versionDates);
  const markdown = buildPortfolioMarkdown(data);

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-page space-y-12">
        <div className="space-y-6">
          <h1 className="page-title">ポートフォリオ</h1>
          <p>codeship で作ったアプリの記録を、1つにまとめました。</p>
          {profile.purpose === "job_hunting" && (
            <JobHuntingGuide versionCount={versions.count} stumbleCount={data.stumbles.length} />
          )}
          <ExportButton markdown={markdown} />
        </div>

        <section aria-labelledby="app">
          <h2 id="app" className="section-title">
            アプリ
          </h2>
          <dl className="panel divide-y divide-line">
            <div className="px-4 py-3">
              <dt className="meta">公開 URL</dt>
              <dd className="break-all">
                {data.publicUrl ? (
                  <a
                    href={data.publicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link underline underline-offset-4"
                  >
                    {data.publicUrl}
                  </a>
                ) : (
                  "公開していません"
                )}
              </dd>
            </div>
            <div className="px-4 py-3">
              <dt className="meta">保存した版</dt>
              <dd>{versions.count}個</dd>
            </div>
            <div className="px-4 py-3">
              <dt className="meta">期間</dt>
              <dd>{versions.period ?? "まだ保存した版がありません"}</dd>
            </div>
          </dl>
        </section>

        {phases.map((phase) => (
          <section key={phase.id} aria-labelledby={`phase-${phase.id}`}>
            <h2 id={`phase-${phase.id}`} className="section-title">
              {phase.title}
            </h2>
            {phase.body === null ? (
              <p className="text-fg-muted">{NOT_WRITTEN}</p>
            ) : (
              <div className="space-y-2">
                <p className="meta">最後に保存した日: {phase.savedOn}</p>
                {/* 生の HTML は描画しない（react-markdown の既定どおりエスケープ）。表は狭い画面では横にスクロールする */}
                <div className="panel prose-ja break-words px-4 py-3 [&_h1]:text-lg [&_h1]:font-bold [&_pre]:overflow-x-auto [&_pre]:whitespace-pre">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{phase.body}</ReactMarkdown>
                </div>
              </div>
            )}
          </section>
        ))}

        <section aria-labelledby="stumbles">
          <h2 id="stumbles" className="section-title">
            つまずき記録
          </h2>
          {data.stumbles.length === 0 ? (
            <p className="text-fg-muted">まだ記録がありません</p>
          ) : (
            <ul className="panel divide-y divide-line">
              {data.stumbles.map((s, i) => (
                <li key={i} className="space-y-3 px-4 py-3">
                  <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <time dateTime={s.occurredOn} className="meta">
                      {s.occurredOn.replaceAll("-", "/")}
                    </time>
                    <span className="font-bold">{s.title}</span>
                    {!s.resolved && (
                      <span className="rounded border border-warn px-1.5 text-sm text-warn">未解決</span>
                    )}
                  </p>
                  <dl className="space-y-3">
                    {STUMBLE_FIELDS.map(({ key, label }) => (
                      <div key={key}>
                        <dt className="meta">{label}</dt>
                        <dd className="whitespace-pre-wrap break-words">{s[key].trim() || "（なし）"}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="scores">
          <h2 id="scores" className="section-title">
            基礎期の点数
          </h2>
          {data.scores.length === 0 ? (
            <p className="text-fg-muted">課題がありません</p>
          ) : (
            <ol className="panel divide-y divide-line">
              {data.scores.map((s, i) => (
                <li
                  key={i}
                  className="flex flex-col gap-1 px-4 py-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
                >
                  <span>
                    <span className="meta mr-2">{s.day === 0 ? "はじめに" : `${s.day}日目`}</span>
                    {s.title}
                  </span>
                  <span className="meta shrink-0">{progressLabel(s)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </main>
    </>
  );
}
