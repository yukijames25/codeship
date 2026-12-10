import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { MentorMfaPolicy } from "@/config/mfa";

/** メンターの画面に入ってよいか: そのまま通す・認証アプリの登録へ・コードの確認へ */
export type MfaGate = "ok" | "enroll" | "verify";

export interface MentorMfaState {
  currentLevel: "aal1" | "aal2";
  hasVerifiedFactor: boolean;
  verifiedFactorIds: string[];
}

/** パスワード再設定で、認証アプリを登録ずみのメンターが aal1 のときの行き先（確かめたら再設定の画面にもどる） */
export const PASSWORD_MFA_VERIFY_URL = "/mentor/mfa/verify?next=%2Fauth%2Fset-password";

/** verify のあとの行き先が使えないときの既定 */
const DEFAULT_MFA_NEXT = "/mentor";

/**
 * 方針と今の状態から、メンターを通すかを決める（純粋な関数）。
 *
 * | 方針     | 認証アプリなし | あり・aal1 | aal2 |
 * |----------|----------------|------------|------|
 * | off      | ok             | ok         | ok   |
 * | optional | ok             | verify     | ok   |
 * | required | enroll         | verify     | ok   |
 */
export function mentorMfaGate(
  policy: MentorMfaPolicy,
  s: { currentLevel: "aal1" | "aal2"; hasVerifiedFactor: boolean },
): MfaGate {
  if (policy === "off") return "ok";
  if (s.currentLevel === "aal2") return "ok";
  if (s.hasVerifiedFactor) return "verify";
  return policy === "required" ? "enroll" : "ok";
}

/**
 * verify のあとの行き先（`next`）として使ってよい値だけを返す。ほかは全部 "/mentor"。
 *
 * 使ってよいのは「/mentor ちょうど・/mentor/ で始まるパス」と「/auth/set-password ちょうど」だけ。
 * `?` と `#` から後ろは見ずに捨てる（合えばパスの部分だけを返す）。
 * `\` を含む・`//` で始まる・`/` で始まらないものは、外のサイトへ飛ばされないよう全部 "/mentor"。
 */
export function safeMfaNext(next: string | null | undefined): string {
  if (!next) return DEFAULT_MFA_NEXT;
  const path = next.split(/[?#]/, 1)[0];
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return DEFAULT_MFA_NEXT;
  if (path === "/mentor" || path.startsWith("/mentor/")) return path;
  if (path === "/auth/set-password") return path;
  return DEFAULT_MFA_NEXT;
}

/** 確認ずみ（verified）の認証アプリ（TOTP）の factor ID。未確認と電話は数えない。 */
export function verifiedTotpFactors(
  user: { factors?: { id: string; factor_type: string; status: string }[] } | null,
): string[] {
  return (user?.factors ?? [])
    .filter((f) => f.factor_type === "totp" && f.status === "verified")
    .map((f) => f.id);
}

/**
 * 署名を確かめたトークン（getClaims）の aal を読む。読めない・知らない値なら null。
 * getAuthenticatorAssuranceLevel() や getSession() は Cookie の中身を確かめずに使うので、ここでは使わない。
 */
async function readVerifiedAal(supabase: SupabaseClient): Promise<"aal1" | "aal2" | null> {
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data) return null;
  const aal: string = data.claims.aal;
  if (aal === "aal1") return "aal1";
  if (aal === "aal2") return "aal2";
  return null;
}

/**
 * メンターの今の状態。aal は getClaims().claims.aal（読めなければ "aal1"）、
 * 認証アプリの有無は getUser() で確かめた user.factors を使う。
 */
export async function readMentorMfaState(supabase: SupabaseClient, user: User): Promise<MentorMfaState> {
  let currentLevel: "aal1" | "aal2" = "aal1";
  try {
    currentLevel = (await readVerifiedAal(supabase)) ?? "aal1";
  } catch {
    currentLevel = "aal1";
  }
  const verifiedFactorIds = verifiedTotpFactors(user);
  return { currentLevel, hasVerifiedFactor: verifiedFactorIds.length > 0, verifiedFactorIds };
}

/**
 * パスワードを変える前に、コードの確認が要るか（方針には関係なく判定する）。
 *
 * - "verify": 役割が mentor・確認ずみの認証アプリが 1 つ以上・aal が aal2 でない
 * - "error": getUser・profiles.role・getClaims のどれかが読めない（止める側にたおす）
 * - "allow": それ以外（学習者・認証アプリが無いメンター・aal2 のメンター）
 */
export async function needsMfaForPasswordChange(
  supabase: SupabaseClient,
): Promise<"allow" | "verify" | "error"> {
  try {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) return "error";
    const user = userData.user;

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single<{ role: "learner" | "mentor" }>();
    if (profileError || !profile) return "error";
    if (profile.role !== "mentor") return "allow";

    if (verifiedTotpFactors(user).length === 0) return "allow";

    const aal = await readVerifiedAal(supabase);
    if (aal === null) return "error";
    return aal === "aal2" ? "allow" : "verify";
  } catch {
    return "error";
  }
}

/** 認証アプリのコードとして送ってよい形か（半角の数字ちょうど 6 けた）。ちがえば Supabase に送らない。 */
export function isSixDigits(code: string): boolean {
  return /^\d{6}$/.test(code);
}
