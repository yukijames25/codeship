"use server";

import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { getUserIdOrNull } from "@/lib/auth";
import { PROJECT_DAILY_SAVE_LIMIT, PROJECT_NOTE_MAX_CHARS } from "@/config/limits";
import { todayInTokyo, tokyoDayStartIso } from "@/lib/dates";
import { errorDetail, logError } from "@/lib/error-log";
import { validateFiles, type ProjectFiles } from "@/lib/project/files";
import { guideTemplateOf } from "@/lib/project/guide-links";
import { libUpdateNeeded, withTemplateLib } from "@/lib/project/lib-update";
import { PROJECT_DRAFT_CONFLICT } from "@/lib/project/messages";
import { configuredPublicAppHost, publicProjectUrl } from "@/lib/project/public-host";
import { PROJECT_APP_NO, loadOwnProject, loadVersion, type ProjectRow } from "@/lib/project/server";
import { TEMPLATE_IDS, loadProjectTemplate, type TemplateId } from "@/lib/project/templates";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const SESSION_EXPIRED = "ログインが切れました。もう一度ログインしてください";
const NOT_IN_DEVELOPMENT = "先に開発期へ進んでください";
const SAVE_FAILED = "保存できませんでした。時間をおいてもう一度お試しください";
const CREATE_FAILED = "プロジェクトを作れませんでした。時間をおいてもう一度お試しください";
const PUBLISH_FAILED = "公開できませんでした。時間をおいてもう一度お試しください";
const UNPUBLISH_FAILED = "公開をやめられませんでした。時間をおいてもう一度お試しください";
const CONFLICT = PROJECT_DRAFT_CONFLICT;
const DAILY_LIMIT = `今日の保存は${PROJECT_DAILY_SAVE_LIMIT}回までです`;
const NOT_READY = "公開の準備ができていません（メンターに伝えてください）";
const NO_PROJECT = "先にプロジェクトを作ってください";
const UNKNOWN_TEMPLATE = "そのひな形はありません";
const VERSION_NOT_FOUND = "その版が見つかりません";
const NOTE_TOO_LONG = `ひとことは${PROJECT_NOTE_MAX_CHARS}字までです`;
const PUBLISH_NOTE = "公開";
const LIB_NOTE = "部品を新しくする";
const NO_LIB = "このプロジェクトには部品（lib/）がありません";

const PAGE = "/development/project";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** updatedAt があれば、失敗でも書きかけは書けている（画面はそれを新しい基準にする） */
type Fail = { ok: false; message: string; updatedAt?: string };

export type CreateProjectResult = { ok: true; projectId: string } | Fail;
export type SaveProjectDraftResult = { ok: true; updatedAt: string } | Fail;
export type SaveProjectVersionResult = { ok: true; versionId: string; updatedAt: string } | Fail;
export type RestoreProjectVersionResult =
  | { ok: true; versionId: string; files: ProjectFiles; updatedAt: string }
  | Fail;
export type PublishProjectResult = { ok: true; url: string; versionId: string; updatedAt: string } | Fail;
export type UnpublishProjectResult = { ok: true } | Fail;
/** versionId が null なら、もう新しかったので何も書いていない（updatedAt は送った base のまま） */
export type RefreshProjectLibResult =
  | { ok: true; files: ProjectFiles; versionId: string | null; updatedAt: string }
  | Fail;

type Session = { supabase: SupabaseClient; userId: string };
/** 例外で終わったときに、誰の失敗かを記録するために持つ */
type Who = { userId: string | null };

/** ログインと開発期を確かめる。だめなら Fail。プロフィールが読めなければ例外。 */
async function developmentSession(who: Who): Promise<Session | Fail> {
  const userId = await getUserIdOrNull();
  if (!userId) return { ok: false, message: SESSION_EXPIRED };
  who.userId = userId;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("phase")
    .eq("id", userId)
    .single<{ phase: string }>();
  if (error || !data) throw new Error(`profiles: ${error?.message ?? "not found"}`);
  if (data.phase !== "development") return { ok: false, message: NOT_IN_DEVELOPMENT };
  return { supabase, userId };
}

function isFail(x: Session | Fail): x is Fail {
  return "ok" in x;
}

/**
 * 書きかけの新しい updated_at。前の値と同じにならないよう、前の値以下なら 1ms 進める
 * （同じ値だと、古い base の自動保存が通ってしまう）。
 */
function nextUpdatedAt(previous: string | null): string {
  const now = Date.now();
  const prev = previous ? Date.parse(previous) : NaN;
  return new Date(Number.isFinite(prev) && prev >= now ? prev + 1 : now).toISOString();
}

/** 今日（日本時間）作った版が上限に達しているか。 */
async function reachedDailyLimit(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const { count, error } = await supabase
    .from("project_versions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", tokyoDayStartIso());
  if (error) throw new Error(`project_versions count: ${error.message}`);
  return (count ?? 0) >= PROJECT_DAILY_SAVE_LIMIT;
}

/** base（画面が読んだときの updated_at）として使える値か */
function isValidBase(base: unknown): base is string {
  return typeof base === "string" && Number.isFinite(Date.parse(base));
}

type WriteVersionResult =
  | { kind: "ok"; versionId: string; updatedAt: string }
  /** 書きかけがほかで変わっていた（何も書いていない） */
  | { kind: "conflict" }
  /** 書きかけは書けたが、版を足せなかった（画面は updatedAt を新しい基準にする） */
  | { kind: "versionFailed"; updatedAt: string };

/**
 * 書きかけを files にし（updated_at が base のときだけ）、それから版を1つ足す。
 * 書きかけを先に書くので、衝突したときは版も書きかけも何も残らない。DB の失敗は例外。
 */
async function writeVersion(
  supabase: SupabaseClient,
  userId: string,
  project: ProjectRow,
  files: ProjectFiles,
  note: string,
  base: string,
): Promise<WriteVersionResult> {
  const updated = await supabase
    .from("projects")
    .update({ files, updated_at: nextUpdatedAt(base) })
    .eq("id", project.id)
    .eq("user_id", userId)
    .eq("updated_at", base)
    .select("updated_at");
  if (updated.error) {
    throw new Error(`projects update: ${updated.error.code} ${updated.error.message}`);
  }
  const rows = (updated.data ?? []) as { updated_at: string }[];
  if (rows.length !== 1) return { kind: "conflict" };
  const updatedAt = rows[0].updated_at;

  const inserted = await supabase
    .from("project_versions")
    .insert({ project_id: project.id, user_id: userId, files, note })
    .select("id")
    .single<{ id: string }>();
  if (inserted.error || !inserted.data) {
    console.error("project_versions insert failed", inserted.error?.code, inserted.error?.message);
    await logError(userId, "project_save", errorDetail(inserted.error ?? "project_versions insert: no row"));
    return { kind: "versionFailed", updatedAt };
  }
  return { kind: "ok", versionId: inserted.data.id, updatedAt };
}

/** 版の日付を「◯月◯日」（日本時間）にする。 */
function monthDay(iso: string): string {
  const [, m, d] = todayInTokyo(new Date(iso)).split("-").map(Number);
  return `${m}月${d}日`;
}

/** プロジェクトを作る。すでにあればそれを返す。 */
export async function createProject(template: TemplateId): Promise<CreateProjectResult> {
  const who: Who = { userId: null };
  try {
    const session = await developmentSession(who);
    if (isFail(session)) return session;
    const { supabase, userId } = session;
    if (typeof template !== "string" || !TEMPLATE_IDS.includes(template)) {
      return { ok: false, message: UNKNOWN_TEMPLATE };
    }

    const existing = await loadOwnProject(supabase, userId);
    if (existing) return { ok: true, projectId: existing.id };

    const files = loadProjectTemplate(template);
    const { data, error } = await supabase
      .from("projects")
      .insert({ user_id: userId, app_no: PROJECT_APP_NO, name: "", files })
      .select("id")
      .single<{ id: string }>();
    if (error?.code === "23505") {
      // 同時に作られたときは、先にできたほうを返す
      const again = await loadOwnProject(supabase, userId);
      if (again) return { ok: true, projectId: again.id };
    }
    if (error || !data) {
      console.error("createProject failed", error?.code, error?.message);
      await logError(userId, "project_save", errorDetail(error ?? "projects insert: no row"));
      return { ok: false, message: CREATE_FAILED };
    }
    revalidatePath(PAGE);
    return { ok: true, projectId: data.id };
  } catch (e) {
    console.error("createProject failed", e);
    await logError(who.userId, "project_save", errorDetail(e));
    return { ok: false, message: CREATE_FAILED };
  }
}

/**
 * 書きかけを保存する。`updated_at` が `baseUpdatedAt` のときだけ1回の UPDATE で書くので、
 * そのあいだに別の保存（版の保存・公開・別の画面）があれば断り、新しい中身を古い中身で上書きしない。
 */
export async function saveProjectDraft(files: ProjectFiles, baseUpdatedAt: string): Promise<SaveProjectDraftResult> {
  const who: Who = { userId: null };
  try {
    const session = await developmentSession(who);
    if (isFail(session)) return session;
    const { supabase, userId } = session;
    const valid = validateFiles(files);
    if (!valid.ok) return valid;
    if (!isValidBase(baseUpdatedAt)) return { ok: false, message: CONFLICT };

    const { data, error } = await supabase
      .from("projects")
      .update({ files: valid.files, updated_at: nextUpdatedAt(baseUpdatedAt) })
      .eq("user_id", userId)
      .eq("app_no", PROJECT_APP_NO)
      .eq("updated_at", baseUpdatedAt)
      .select("updated_at");
    if (error) {
      console.error("saveProjectDraft failed", error.code, error.message);
      await logError(userId, "project_save", errorDetail(error));
      return { ok: false, message: SAVE_FAILED };
    }
    const rows = (data ?? []) as { updated_at: string }[];
    if (rows.length !== 1) return { ok: false, message: CONFLICT };
    return { ok: true, updatedAt: rows[0].updated_at };
  } catch (e) {
    console.error("saveProjectDraft failed", e);
    await logError(who.userId, "project_save", errorDetail(e));
    return { ok: false, message: SAVE_FAILED };
  }
}

/**
 * 版を保存する（書きかけも同じ中身にする）。書きかけの updated_at が baseUpdatedAt でなければ
 * （ほかの画面で新しい中身になっていれば）断り、何も書かない。
 */
export async function saveProjectVersion(
  files: ProjectFiles,
  note: string,
  baseUpdatedAt: string,
): Promise<SaveProjectVersionResult> {
  const who: Who = { userId: null };
  try {
    const session = await developmentSession(who);
    if (isFail(session)) return session;
    const { supabase, userId } = session;
    const valid = validateFiles(files);
    if (!valid.ok) return valid;
    if (typeof note !== "string") return { ok: false, message: SAVE_FAILED };
    const trimmed = note.trim();
    if (trimmed.length > PROJECT_NOTE_MAX_CHARS) return { ok: false, message: NOTE_TOO_LONG };
    if (!isValidBase(baseUpdatedAt)) return { ok: false, message: CONFLICT };

    const project = await loadOwnProject(supabase, userId);
    if (!project) return { ok: false, message: NO_PROJECT };
    if (await reachedDailyLimit(supabase, userId)) return { ok: false, message: DAILY_LIMIT };

    const result = await writeVersion(supabase, userId, project, valid.files, trimmed, baseUpdatedAt);
    if (result.kind === "conflict") return { ok: false, message: CONFLICT };
    revalidatePath(PAGE);
    if (result.kind === "versionFailed") return { ok: false, message: SAVE_FAILED, updatedAt: result.updatedAt };
    return { ok: true, versionId: result.versionId, updatedAt: result.updatedAt };
  } catch (e) {
    console.error("saveProjectVersion failed", e);
    await logError(who.userId, "project_save", errorDetail(e));
    return { ok: false, message: SAVE_FAILED };
  }
}

/** 前の版の中身で新しい版を作り、書きかけも戻す。書きかけが baseUpdatedAt から変わっていれば断る。 */
export async function restoreProjectVersion(
  versionId: string,
  baseUpdatedAt: string,
): Promise<RestoreProjectVersionResult> {
  const who: Who = { userId: null };
  try {
    const session = await developmentSession(who);
    if (isFail(session)) return session;
    const { supabase, userId } = session;
    if (typeof versionId !== "string" || !UUID_RE.test(versionId)) {
      return { ok: false, message: VERSION_NOT_FOUND };
    }
    if (!isValidBase(baseUpdatedAt)) return { ok: false, message: CONFLICT };

    const project = await loadOwnProject(supabase, userId);
    if (!project) return { ok: false, message: NO_PROJECT };
    // メンターは RLS で他人の版も読めるので、自分のプロジェクトの版かを確かめる
    const version = await loadVersion(supabase, versionId);
    if (!version || version.project_id !== project.id) return { ok: false, message: VERSION_NOT_FOUND };
    const valid = validateFiles(version.files);
    if (!valid.ok) return valid;
    if (await reachedDailyLimit(supabase, userId)) return { ok: false, message: DAILY_LIMIT };

    const note = `${monthDay(version.created_at)}の版に戻す`;
    const result = await writeVersion(supabase, userId, project, valid.files, note, baseUpdatedAt);
    if (result.kind === "conflict") return { ok: false, message: CONFLICT };
    revalidatePath(PAGE);
    if (result.kind === "versionFailed") return { ok: false, message: SAVE_FAILED, updatedAt: result.updatedAt };
    return { ok: true, versionId: result.versionId, files: valid.files, updatedAt: result.updatedAt };
  } catch (e) {
    console.error("restoreProjectVersion failed", e);
    await logError(who.userId, "project_save", errorDetail(e));
    return { ok: false, message: SAVE_FAILED };
  }
}

/**
 * 「部品を新しくする」: 画面が送った今の中身（未保存の編集をふくむ）の lib/ だけを、シフト管理のひな形の
 * lib/ に入れかえ、書きかけと版（ひとこと「部品を新しくする」）を1回で書く。「版に戻す」で元に戻せる。
 * もう新しければ何も書かない。書きかけが baseUpdatedAt から変わっていれば断る。
 */
export async function refreshProjectLib(
  files: ProjectFiles,
  baseUpdatedAt: string,
): Promise<RefreshProjectLibResult> {
  const who: Who = { userId: null };
  try {
    const session = await developmentSession(who);
    if (isFail(session)) return session;
    const { supabase, userId } = session;
    const valid = validateFiles(files);
    if (!valid.ok) return valid;
    if (!isValidBase(baseUpdatedAt)) return { ok: false, message: CONFLICT };
    if (guideTemplateOf(valid.files) !== "shift") return { ok: false, message: NO_LIB };

    const project = await loadOwnProject(supabase, userId);
    if (!project) return { ok: false, message: NO_PROJECT };
    const template = loadProjectTemplate("shift");
    if (!libUpdateNeeded(valid.files, template)) {
      // 書かないときも、別の画面で変わっていれば知らせる（古い中身を「保存できた」にしない）
      if (project.updated_at !== baseUpdatedAt) return { ok: false, message: CONFLICT };
      return { ok: true, files: valid.files, versionId: null, updatedAt: baseUpdatedAt };
    }
    const next = validateFiles(withTemplateLib(valid.files, template));
    if (!next.ok) return next;
    if (await reachedDailyLimit(supabase, userId)) return { ok: false, message: DAILY_LIMIT };

    const result = await writeVersion(supabase, userId, project, next.files, LIB_NOTE, baseUpdatedAt);
    if (result.kind === "conflict") return { ok: false, message: CONFLICT };
    revalidatePath(PAGE);
    if (result.kind === "versionFailed") return { ok: false, message: SAVE_FAILED, updatedAt: result.updatedAt };
    return { ok: true, files: next.files, versionId: result.versionId, updatedAt: result.updatedAt };
  } catch (e) {
    console.error("refreshProjectLib failed", e);
    await logError(who.userId, "project_save", errorDetail(e));
    return { ok: false, message: SAVE_FAILED };
  }
}

/** 公開 ID（推測できない 22 文字の base64url）。 */
function newPublicId(): string {
  return randomBytes(16).toString("base64url");
}

/**
 * 新しい版「公開」を作り、書きかけも同じ中身にして、その版を公開する。
 * `public_id`・`published_version_id` は学習者には書けないので、管理用クライアントで書く。
 */
export async function publishProject(files: ProjectFiles, baseUpdatedAt: string): Promise<PublishProjectResult> {
  const who: Who = { userId: null };
  try {
    const session = await developmentSession(who);
    if (isFail(session)) return session;
    const { supabase, userId } = session;
    const valid = validateFiles(files);
    if (!valid.ok) return valid;
    const host = configuredPublicAppHost();
    if (!host) return { ok: false, message: NOT_READY };
    if (!isValidBase(baseUpdatedAt)) return { ok: false, message: CONFLICT };

    const project = await loadOwnProject(supabase, userId);
    if (!project) return { ok: false, message: NO_PROJECT };
    if (await reachedDailyLimit(supabase, userId)) return { ok: false, message: DAILY_LIMIT };

    // 管理用クライアントを先に作る。作れない（設定の不備）なら何も書かずに断る
    let admin: SupabaseClient;
    try {
      admin = createSupabaseAdminClient();
    } catch (e) {
      console.error("publishProject admin client failed", e);
      await logError(userId, "project_publish", errorDetail(e));
      return { ok: false, message: NOT_READY };
    }

    const written = await writeVersion(supabase, userId, project, valid.files, PUBLISH_NOTE, baseUpdatedAt);
    if (written.kind === "conflict") return { ok: false, message: CONFLICT };
    if (written.kind === "versionFailed") {
      revalidatePath(PAGE);
      return { ok: false, message: PUBLISH_FAILED, updatedAt: written.updatedAt };
    }
    const { versionId, updatedAt } = written;
    const publicId = project.public_id ?? newPublicId();
    const { data, error } = await admin
      .from("projects")
      .update({ public_id: publicId, published_version_id: versionId })
      .eq("id", project.id)
      .eq("user_id", userId)
      .select("public_id")
      .single<{ public_id: string }>();
    if (error || !data) {
      console.error("publishProject failed", error?.code, error?.message);
      await logError(userId, "project_publish", errorDetail(error ?? "projects update: no row"));
      // 書きかけと版はもう書いた。updatedAt を返さないと、画面の次の自動保存が衝突になってしまう
      revalidatePath(PAGE);
      return { ok: false, message: PUBLISH_FAILED, updatedAt };
    }
    revalidatePath(PAGE);
    return { ok: true, url: publicProjectUrl(host, data.public_id), versionId, updatedAt };
  } catch (e) {
    console.error("publishProject failed", e);
    await logError(who.userId, "project_publish", errorDetail(e));
    return { ok: false, message: PUBLISH_FAILED };
  }
}

/** 公開をやめる（`public_id` と `published_version_id` を null に）。 */
export async function unpublishProject(): Promise<UnpublishProjectResult> {
  const who: Who = { userId: null };
  try {
    const session = await developmentSession(who);
    if (isFail(session)) return session;
    const { supabase, userId } = session;
    const project = await loadOwnProject(supabase, userId);
    if (!project) return { ok: false, message: NO_PROJECT };

    const admin = createSupabaseAdminClient();
    const { error } = await admin
      .from("projects")
      .update({ public_id: null, published_version_id: null })
      .eq("id", project.id)
      .eq("user_id", userId);
    if (error) {
      console.error("unpublishProject failed", error.code, error.message);
      await logError(userId, "project_publish", errorDetail(error));
      return { ok: false, message: UNPUBLISH_FAILED };
    }
    revalidatePath(PAGE);
    return { ok: true };
  } catch (e) {
    console.error("unpublishProject failed", e);
    await logError(who.userId, "project_publish", errorDetail(e));
    return { ok: false, message: UNPUBLISH_FAILED };
  }
}
