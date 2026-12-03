import { notFound, redirect } from "next/navigation";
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

/** ログイン中のユーザーとプロフィールを返す。未ログインなら /login へ。 */
export async function requireUser(): Promise<{ userId: string; profile: Profile }> {
  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) redirect("/login");

  const userId = userData.user.id;
  const { data, error } = await supabase
    .from("profiles")
    .select("id, display_name, role, purpose, start_date, target_end_date, phase")
    .eq("id", userId)
    .single<ProfileRow>();
  // ログイン済みなのにプロフィールが無い場合、/login に戻すとループするので理由つきで戻す
  // （/login は error=profile のときログイン済みでも / へ送り返さない）
  if (error || !data) redirect("/login?error=profile");

  return { userId, profile: toProfile(data) };
}

/** メンターだけが通れる。メンターでなければ 404。 */
export async function requireMentor(): Promise<{ userId: string; profile: Profile }> {
  const result = await requireUser();
  if (result.profile.role !== "mentor") notFound();
  return result;
}
