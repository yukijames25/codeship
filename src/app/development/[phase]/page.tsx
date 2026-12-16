import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Nav } from "@/app/_components/nav";
import { remainingLine } from "@/app/development-home";
import { LessonMarkdown } from "@/app/lessons/_components/lesson-markdown";
import { requireUser } from "@/lib/auth";
import { PHASE_IDS, getPhase, isPhaseId } from "@/lib/content/phase";
import { dateTimeInTokyo } from "@/lib/dates";
import {
  DAILY_REVIEW_LIMIT,
  RETRO_NEEDS_VERSION,
  REVIEW_BODY_MAX,
  changedBefore,
  nextStepLink,
  remainingDaysLabel,
} from "@/lib/development";
import { loadMyDevelopment } from "../load-development";
import { CHANGED_NOT_REVIEWED, ChangeLaterGuide, ChangedBeforeNotice } from "./change-notes";
import { PhaseEditor } from "./phase-editor";
import { PhaseHint } from "./phase-hint";
import { ReviewView } from "./review-view";
import { PhaseVersionList } from "./version-list";

// ログイン中のユーザーの成果物を見るので、ビルド時に静的生成しない
export const dynamic = "force-dynamic";

// このページから呼ぶ Server Action（AI レビュー）の制限時間。AI は1回30秒で打ち切り、形が崩れたら1回だけ頼み直すので
// 最長でおよそ60秒かかる（Next の maxDuration はページ単位で、そのページの Server Action すべてに効く）
export const maxDuration = 60;

const AI_NOTICE = "保存した文章は AI レビューのために外部の AI（Groq）に送られます。同僚の実名は書かないでください";

export async function generateMetadata(props: { params: Promise<{ phase: string }> }): Promise<Metadata> {
  const { phase } = await props.params;
  return { title: `${isPhaseId(phase) ? getPhase(phase).title : "開発期"} | codeship` };
}

export default async function PhasePage(props: { params: Promise<{ phase: string }> }) {
  const { phase: phaseId } = await props.params;
  if (!isPhaseId(phaseId)) notFound();
  const { userId, profile } = await requireUser();
  if (profile.phase !== "development") redirect("/development/start");

  const phase = getPhase(phaseId);
  const isRetro = phaseId === "retro";
  const { artifacts, reviews, statuses } = await loadMyDevelopment(userId, { checkRetro: isRetro });
  const index = PHASE_IDS.indexOf(phaseId);
  const status = statuses[index];
  const prev = index > 0 ? getPhase(PHASE_IDS[index - 1]) : null;
  const locked = !status.unlocked;

  // 版は古い順に 1, 2, 3…と番号をふる（表示は新しい順）
  const versions = artifacts.filter((a) => a.phase === phaseId);
  const versionNo = new Map(versions.map((a, i) => [a.id, versions.length - i]));
  const myReviews = reviews.filter((r) => r.phase === phaseId);
  const criteria = phase.criteria.map((c) => ({ id: c.id, title: c.title }));
  const remaining = remainingDaysLabel(profile.targetEndDate);
  const next = nextStepLink(phaseId);
  const changed = changedBefore(statuses, phaseId);

  return (
    <>
      <Nav profile={profile} />
      <main className="page max-w-page space-y-10">
        <div>
          <p className="meta mb-4">
            <Link href="/" className="text-link underline underline-offset-4">
              ホームへ戻る
            </Link>
          </p>
          <p className="meta">
            開発期 {phase.order} / {PHASE_IDS.length}
          </p>
          <h1 className="page-title">{phase.title}</h1>
          <p className="mt-3 text-prose">{phase.purpose}</p>
          <p className="meta mt-3">{remainingLine(remaining)}</p>
          {status.changedSinceReview && (
            <p className="panel mt-4 border-l-4 border-l-warn px-4 py-3">{CHANGED_NOT_REVIEWED}</p>
          )}
          {status.reviewed && !status.changedSinceReview && (
            <p className="panel mt-4 border-l-4 border-l-ok px-4 py-3">
              {phase.title}のレビューを受けました。
              <Link href={next.href} className="ml-1 font-bold text-link underline underline-offset-4">
                {next.label}
              </Link>
            </p>
          )}
        </div>

        <section aria-labelledby="guide-heading">
          <h2 id="guide-heading" className="section-title">
            書き方
          </h2>
          <LessonMarkdown body={phase.guide} />
        </section>

        <ChangeLaterGuide />

        <section aria-labelledby="criteria-heading">
          <h2 id="criteria-heading" className="section-title">
            AI が見る基準
          </h2>
          <ul className="panel divide-y divide-line">
            {phase.criteria.map((c) => (
              <li key={c.id} className="px-4 py-2">
                {c.title}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="write-heading" className="space-y-4">
          <h2 id="write-heading" className="section-title">
            書く
          </h2>
          <p className="panel border-l-4 border-l-highlight px-4 py-3">{AI_NOTICE}</p>
          <ChangedBeforeNotice
            changed={changed}
            currentTitle={phase.title}
            titleOf={(id) => getPhase(id).title}
          />
          {locked && isRetro && (
            <p className="panel border-l-4 border-l-warn px-4 py-3">
              {RETRO_NEEDS_VERSION}
              <br />
              <Link href="/development/project" className="text-link underline underline-offset-4">
                実装へ
              </Link>
            </p>
          )}
          {locked && !isRetro && prev && (
            <p className="panel border-l-4 border-l-warn px-4 py-3">
              先に{prev.title}のレビューを受けましょう
              <br />
              <Link href={`/development/${prev.id}`} className="text-link underline underline-offset-4">
                {prev.title}へ
              </Link>
            </p>
          )}
          <PhaseEditor
            phase={phaseId}
            userId={userId}
            template={phase.template}
            savedBody={status.latest?.body ?? null}
            locked={locked}
            reviewMax={REVIEW_BODY_MAX}
            criteria={criteria}
            next={next}
            listedLatestId={status.latest?.id ?? null}
            reviewDailyLimit={DAILY_REVIEW_LIMIT}
          />
        </section>

        {/* 実装の前のフェーズでは、書きながら AI に相談できる（文章は書かせず、問いとヒントだけ） */}
        {!locked && !isRetro && <PhaseHint userId={userId} phase={phaseId} />}

        <section aria-labelledby="versions-heading">
          <h2 id="versions-heading" className="section-title">
            保存した版（{versions.length}）
          </h2>
          {versions.length > 0 && <p className="meta mb-2">版を開くと、そのときの文章を読めます</p>}
          <PhaseVersionList
            versions={versions.map((a) => ({
              id: a.id,
              no: versionNo.get(a.id) ?? 0,
              body: a.body,
              created_at: a.created_at,
            }))}
          />
        </section>

        <section aria-labelledby="reviews-heading" className="space-y-6">
          <h2 id="reviews-heading" className="section-title">
            過去のレビュー
          </h2>
          {myReviews.length === 0 ? (
            <p className="meta">まだレビューを受けていません</p>
          ) : (
            myReviews.map((r) => (
              <article key={r.id} className="space-y-3">
                <h3 className="font-bold">
                  {dateTimeInTokyo(r.created_at)}
                  {versionNo.has(r.artifact_id) && (
                    <a
                      href={`#version-${r.artifact_id}`}
                      className="meta ml-3 font-normal text-link underline underline-offset-4"
                    >
                      版 {versionNo.get(r.artifact_id)} へのレビュー
                    </a>
                  )}
                </h3>
                {r.status === "ok" && r.result ? (
                  <ReviewView result={r.result} criteria={criteria} />
                ) : (
                  <p className="panel px-4 py-3">このときは AI のレビューを受けられませんでした</p>
                )}
              </article>
            ))
          )}
        </section>
      </main>
    </>
  );
}
