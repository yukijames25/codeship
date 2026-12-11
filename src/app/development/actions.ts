"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getUserIdOrNull } from "@/lib/auth";
import { PHASE_IDS, getPhase, isPhaseId, loadLearnedScope, type PhaseId } from "@/lib/content/phase";
import { daysRemaining, tokyoDayStartIso } from "@/lib/dates";
import { errorDetail, logError, reasonDetail } from "@/lib/error-log";
import {
  APP_NO,
  DAILY_REVIEW_LIMIT,
  REVIEW_BODY_MAX,
  RETRO_NEEDS_VERSION,
  SAVE_BODY_MAX,
  canWriteRetro,
  phaseStatuses,
  type ArtifactRow,
  type PhaseStatus,
  type ReviewRow,
} from "@/lib/development";
import { requestReview, type ReviewOutcome } from "@/lib/review/client";
import type { ReviewResult } from "@/lib/review/result";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const SESSION_EXPIRED = "ログインが切れました。もう一度ログインしてください";
const NOT_FOUND = "ページが見つかりません";
const SAVE_FAILED = "保存できませんでした。時間をおいてもう一度お試しください";
const SAVE_TOO_LONG = "長すぎて保存できません（50,000字まで）";
const LOCKED = "前のフェーズのレビューを先に受けましょう";
const NOT_SAVED = "先に保存してください";
const REVIEW_TOO_LONG = "長すぎます。8,000字以内にしてからレビューを受けてください（保存はできています）";
const DAILY_LIMIT = "今日のレビューは20回までです。明日またどうぞ";
const RATE_LIMITED = "AI が混み合っています。しばらく待ってからもう一度どうぞ。先に進むことはできます";
const RATE_LIMITED_DAY = "今日は AI の無料枠を使い切りました。明日またレビューできます。先に進むことはできます";
const UNAVAILABLE = "いまは AI のレビューを受けられませんでした。先に進めます。あとでもう一度レビューできます";
const TIMED_OUT = "AI の返事に時間がかかりすぎました。少し待ってからもう一度どうぞ。先に進むことはできます";

function unavailableMessage(outcome: Extract<ReviewOutcome, { status: "unavailable" }>): string {
  if (outcome.reason === "rate_limited") return outcome.scope === "day" ? RATE_LIMITED_DAY : RATE_LIMITED;
  if (outcome.reason === "timeout") return TIMED_OUT;
  return UNAVAILABLE;
}
const NOT_IN_DEVELOPMENT = "先に開発期へ進んでください";
const REVIEW_SAVE_FAILED = "AI のレビューを保存できませんでした。時間をおいてもう一度お試しください";
const ENTER_FAILED = "開発期へ進めませんでした。時間をおいてもう一度お試しください";

type Fail = { ok: false; message: string };

export type SaveArtifactResult = { ok: true; id: string } | Fail;
export type ReviewArtifactResult =
  | { ok: true; review: { status: "ok"; result: ReviewResult } | { status: "unavailable"; message: string } }
  | Fail;

/** 自分の成果物とレビューを、ユーザーのクライアント（RLS あり）で app_no = 1 に絞って読む。 */
async function loadOwnRows(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ artifacts: ArtifactRow[]; reviews: ReviewRow[] }> {
  const [artifacts, reviews] = await Promise.all([
    supabase
      .from("phase_artifacts")
      .select("id, phase, body, created_at")
      .eq("user_id", userId)
      .eq("app_no", APP_NO)
      .order("created_at", { ascending: false }),
    supabase
      .from("artifact_reviews")
      .select("id, artifact_id, phase, status, result, model, created_at")
      .eq("user_id", userId)
      .eq("app_no", APP_NO)
      .order("created_at", { ascending: false }),
  ]);
  if (artifacts.error) throw new Error(`phase_artifacts: ${artifacts.error.message}`);
  if (reviews.error) throw new Error(`artifact_reviews: ${reviews.error.message}`);
  return {
    artifacts: (artifacts.data ?? []) as ArtifactRow[],
    reviews: (reviews.data ?? []) as ReviewRow[],
  };
}

type OwnProfile = { phase: string; target_end_date: string | null };

/** 自分のプロフィール（期と終了日）を、ユーザーのクライアント（RLS あり）で読む。読めなければ例外。 */
async function loadOwnProfile(supabase: SupabaseClient, userId: string): Promise<OwnProfile> {
  const { data, error } = await supabase
    .from("profiles")
    .select("phase, target_end_date")
    .eq("id", userId)
    .single<OwnProfile>();
  if (error) throw new Error(`profiles: ${error.message}`);
  if (!data) throw new Error("profiles: not found");
  return data;
}

const PREVIOUS_TRUNCATED_NOTE = "（長いので、ここまでを参考にしています）";

/** 前のフェーズの本文も AI に送るので、レビューする本文と同じ上限で切る（無料枠を守る）。 */
function capPrevious(body: string): string {
  if (body.length <= REVIEW_BODY_MAX) return body;
  return `${body.slice(0, REVIEW_BODY_MAX)}\n${PREVIOUS_TRUNCATED_NOTE}`;
}

function statusOf(statuses: PhaseStatus[], phase: PhaseId): PhaseStatus {
  return statuses[PHASE_IDS.indexOf(phase)];
}

/** 成果物を1版保存する。最新版と同じ本文なら新しい版を作らずにその id を返す。 */
export async function saveArtifact(phase: string, body: string): Promise<SaveArtifactResult> {
  // 例外で終わったときに、誰の失敗かを記録するために持つ
  let who: string | null = null;
  try {
    const userId = await getUserIdOrNull();
    if (!userId) return { ok: false, message: SESSION_EXPIRED };
    who = userId;
    if (typeof phase !== "string" || !isPhaseId(phase)) return { ok: false, message: NOT_FOUND };
    if (typeof body !== "string") return { ok: false, message: SAVE_FAILED };
    if (body.length > SAVE_BODY_MAX) return { ok: false, message: SAVE_TOO_LONG };

    const supabase = await createSupabaseServerClient();
    const profile = await loadOwnProfile(supabase, userId);
    if (profile.phase !== "development") return { ok: false, message: NOT_IN_DEVELOPMENT };
    const projectSaved = phase === "retro" && (await canWriteRetro(supabase, userId));
    if (phase === "retro" && !projectSaved) return { ok: false, message: RETRO_NEEDS_VERSION };
    const { artifacts, reviews } = await loadOwnRows(supabase, userId);
    const status = statusOf(phaseStatuses(artifacts, reviews, { projectSaved }), phase);
    if (!status.unlocked) return { ok: false, message: LOCKED };
    if (status.latest && status.latest.body === body) return { ok: true, id: status.latest.id };

    const { data, error } = await supabase
      .from("phase_artifacts")
      .insert({ user_id: userId, app_no: APP_NO, phase, body })
      .select("id")
      .single<{ id: string }>();
    if (error || !data) {
      console.error("saveArtifact failed", error?.code, error?.message);
      await logError(userId, "artifact_save", errorDetail(error ?? "phase_artifacts insert: no row"));
      return { ok: false, message: SAVE_FAILED };
    }
    revalidatePath("/development/" + phase);
    revalidatePath("/");
    return { ok: true, id: data.id };
  } catch (e) {
    console.error("saveArtifact failed", e);
    await logError(who, "artifact_save", errorDetail(e));
    return { ok: false, message: SAVE_FAILED };
  }
}

/**
 * 最新版を AI にレビューしてもらい、結果を service role で artifact_reviews に残す。
 * 断るとき（保存版が無い・長すぎる・鍵がかかっている・今日の上限）は AI を呼ばず、行も作らない。
 */
export async function reviewArtifact(phase: string): Promise<ReviewArtifactResult> {
  let who: string | null = null;
  try {
    const userId = await getUserIdOrNull();
    if (!userId) return { ok: false, message: SESSION_EXPIRED };
    who = userId;
    if (typeof phase !== "string" || !isPhaseId(phase)) return { ok: false, message: NOT_FOUND };

    const supabase = await createSupabaseServerClient();
    const profile = await loadOwnProfile(supabase, userId);
    if (profile.phase !== "development") return { ok: false, message: NOT_IN_DEVELOPMENT };
    const projectSaved = phase === "retro" && (await canWriteRetro(supabase, userId));
    if (phase === "retro" && !projectSaved) return { ok: false, message: RETRO_NEEDS_VERSION };
    const { artifacts, reviews } = await loadOwnRows(supabase, userId);
    const statuses = phaseStatuses(artifacts, reviews, { projectSaved });
    const status = statusOf(statuses, phase);
    const latest = status.latest;
    if (!latest) return { ok: false, message: NOT_SAVED };
    if (latest.body.length > REVIEW_BODY_MAX) return { ok: false, message: REVIEW_TOO_LONG };
    if (!status.unlocked) return { ok: false, message: LOCKED };

    const dayStart = Date.parse(tokyoDayStartIso());
    const todayCount = reviews.filter((r) => Date.parse(r.created_at) >= dayStart).length;
    if (todayCount >= DAILY_REVIEW_LIMIT) return { ok: false, message: DAILY_LIMIT };

    const targetEndDate = profile.target_end_date;

    // 結果を書く管理用クライアントを先に作る。作れない（設定の不備）なら AI を呼ばずに断る（無料枠を使わない）
    let admin: SupabaseClient;
    try {
      admin = createSupabaseAdminClient();
    } catch (e) {
      console.error("reviewArtifact admin client failed", e);
      await logError(userId, "review", errorDetail(e));
      return { ok: false, message: REVIEW_SAVE_FAILED };
    }

    const content = getPhase(phase);
    const index = PHASE_IDS.indexOf(phase);
    const prevId = index > 0 ? PHASE_IDS[index - 1] : null;
    const prevLatest = prevId ? statuses[index - 1].latest : null;

    const outcome = await requestReview({
      phaseId: phase,
      phaseTitle: content.title,
      purpose: content.purpose,
      criteria: content.criteria,
      remainingDays: targetEndDate ? daysRemaining(targetEndDate) : null,
      scope: loadLearnedScope(),
      previous: prevId && prevLatest ? { title: getPhase(prevId).title, body: capPrevious(prevLatest.body) } : null,
      body: latest.body,
    });
    // 受けられなかった理由（鍵が無い・429・時間切れなど）は artifact_reviews に列が無いので、記録に残す
    if (outcome.status === "unavailable") {
      await logError(userId, "review", reasonDetail(outcome.reason, outcome.scope));
    }

    // AI を呼んだあとで行を書けなかったときは、保存の失敗ではなくレビューを残せなかったと伝える
    try {
      const { error } = await admin.from("artifact_reviews").insert({
        user_id: userId,
        app_no: APP_NO,
        artifact_id: latest.id,
        phase,
        status: outcome.status,
        result: outcome.status === "ok" ? outcome.result : null,
        model: outcome.model,
      });
      if (error) {
        console.error("reviewArtifact insert failed", error.code, error.message);
        await logError(userId, "review", errorDetail(error));
        return { ok: false, message: REVIEW_SAVE_FAILED };
      }
    } catch (e) {
      console.error("reviewArtifact insert failed", e);
      await logError(userId, "review", errorDetail(e));
      return { ok: false, message: REVIEW_SAVE_FAILED };
    }
    revalidatePath("/development/" + phase);
    revalidatePath("/");

    if (outcome.status === "ok") return { ok: true, review: { status: "ok", result: outcome.result } };
    return {
      ok: true,
      review: { status: "unavailable", message: unavailableMessage(outcome) },
    };
  } catch (e) {
    console.error("reviewArtifact failed", e);
    await logError(who, "review", errorDetail(e));
    return { ok: false, message: SAVE_FAILED };
  }
}

async function callEnterDevelopment(): Promise<{ ok: true } | Fail> {
  try {
    const userId = await getUserIdOrNull();
    if (!userId) return { ok: false, message: SESSION_EXPIRED };
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.rpc("enter_development");
    if (error) {
      console.error("enterDevelopment failed", error.code, error.message);
      return { ok: false, message: ENTER_FAILED };
    }
    return { ok: true };
  } catch (e) {
    console.error("enterDevelopment failed", e);
    return { ok: false, message: ENTER_FAILED };
  }
}

/** 開発期へ進む。成功したらホームへ移る（redirect は例外で抜けるので try の外で呼ぶ）。 */
export async function enterDevelopment(): Promise<Fail | never> {
  const result = await callEnterDevelopment();
  if (!result.ok) return result;
  revalidatePath("/");
  redirect("/");
}
