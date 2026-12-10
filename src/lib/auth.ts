import type { SupabaseClient, User } from "@supabase/supabase-js";
import { notFound, redirect } from "next/navigation";
import { MENTOR_MFA_POLICY } from "@/config/mfa";
import { mentorMfaGate, readMentorMfaState, safeMfaNext } from "@/lib/mfa";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface Profile {
  id: string;
  displayName: string;
  role: "learner" | "mentor";
  purpose: "job_hunting" | "other";
  startDate: string | null;
  targetEndDate: string | null;
  phase: "basics" | "development";
}

interface ProfileRow {
  id: string;
  display_name: string;
  role: Profile["role"];
  purpose: Profile["purpose"];
  start_date: string | null;
  target_end_date: string | null;
  phase: Profile["phase"];
}

function toProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    displayName: row.display_name,
    role: row.role,
    purpose: row.purpose,
    startDate: row.start_date,
    targetEndDate: row.target_end_date,
    phase: row.phase,
  };
}

/**
 * ログイン中のユーザー ID。未ログインなら null（redirect しない）。
 * クライアントから呼ぶ Server Action で、画面を離れさせたくないときに使う。
 */
export async function getUserIdOrNull(): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user.id;
}

/**
 * ログイン中のユーザー ID と役割。未ログイン・プロフィールが読めないときは null（redirect しない）。
 * Server Action で「ログイン切れ」をメッセージで返したいときに使う。
 */
export async function getUserRoleOrNull(): Promise<{ userId: string; role: Profile["role"] } | null> {
  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userData.user.id)
    .single<{ role: Profile["role"] }>();
  if (error || !data) return null;
  return { userId: userData.user.id, role: data.role };
}

const PROFILE_COLUMNS = "id, display_name, role, purpose, start_date, target_end_date, phase";

type LoadResult =
  | { kind: "ok"; supabase: SupabaseClient; user: User; profile: Profile }
  | { kind: "signed_out" }
  | { kind: "no_profile" };

/**
 * getUser()（1 回だけ）とプロフィールを読む。redirect はしない。
 * 呼ぶ側が、ページなら redirect、action ならメッセージに変える。
 */
async function loadUserAndProfile(): Promise<LoadResult> {
  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return { kind: "signed_out" };

  const user = userData.user;
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", user.id)
    .single<ProfileRow>();
  if (error || !data) return { kind: "no_profile" };

  return { kind: "ok", supabase, user, profile: toProfile(data) };
}

/** ページ用: 未ログインなら /login、プロフィールが無ければ理由つきで /login へ。 */
async function requireLoaded(): Promise<{ supabase: SupabaseClient; user: User; profile: Profile }> {
  const loaded = await loadUserAndProfile();
  if (loaded.kind === "signed_out") redirect("/login");
  // ログイン済みなのにプロフィールが無い場合、/login に戻すとループするので理由つきで戻す
  // （/login は error=profile のときログイン済みでも / へ送り返さない）
  if (loaded.kind === "no_profile") redirect("/login?error=profile");
  return loaded;
}

/** ログイン中のユーザーとプロフィールを返す。未ログインなら /login へ。 */
export async function requireUser(): Promise<{ userId: string; profile: Profile }> {
  const { user, profile } = await requireLoaded();
  return { userId: user.id, profile };
}

/**
 * メンターだけが通れる（ページと、redirect してよい Server Action 用）。
 * メンターでなければ 404。二段階認証がまだなら、登録（setup）か確認（verify）の画面へ。
 * nextPath は確認のあとに戻る先（自分のパス）。省略時は /mentor。safeMfaNext を通す。
 */
export async function requireMentor(nextPath?: string): Promise<{ userId: string; profile: Profile }> {
  const { supabase, user, profile } = await requireLoaded();
  if (profile.role !== "mentor") notFound();

  const state = await readMentorMfaState(supabase, user);
  const gate = mentorMfaGate(MENTOR_MFA_POLICY, state);
  if (gate === "enroll") redirect("/mentor/mfa/setup");
  if (gate === "verify") redirect(`/mentor/mfa/verify?next=${encodeURIComponent(safeMfaNext(nextPath))}`);

  return { userId: user.id, profile };
}

/**
 * メンターかどうかだけを見る（二段階認証の gate は見ない）。
 * 二段階認証の画面（登録・確認・設定）用。ここで gate を見ると画面がループする。
 */
export async function requireMentorSignedIn(): Promise<{ userId: string; profile: Profile; user: User }> {
  const { user, profile } = await requireLoaded();
  if (profile.role !== "mentor") notFound();
  return { userId: user.id, profile, user };
}

/** メッセージで返す Server Action 用の、メンターの入口の結果 */
export type MentorAccess = "ok" | "signed_out" | "not_mentor" | "mfa";

/** 二段階認証のコードがまだのときに action が返すメッセージ */
export const MFA_PENDING_MESSAGE = "確認コードの入力がまだです。ページを読みなおしてください。";

/**
 * メッセージで返す Server Action 用（redirect しない）。
 * "ok" のときだけ先へ進み、service role のクライアントはそのあとに作る。読めない・例外は "signed_out"。
 */
export async function getMentorAccess(): Promise<MentorAccess> {
  try {
    const loaded = await loadUserAndProfile();
    if (loaded.kind !== "ok") return "signed_out";
    if (loaded.profile.role !== "mentor") return "not_mentor";
    const state = await readMentorMfaState(loaded.supabase, loaded.user);
    return mentorMfaGate(MENTOR_MFA_POLICY, state) === "ok" ? "ok" : "mfa";
  } catch {
    return "signed_out";
  }
}
