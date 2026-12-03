import { z } from "zod";

/** 学習期間の日数（開始日 + 60日 = 終了予定日） */
export const LEARNING_PERIOD_DAYS = 60;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** YYYY-MM-DD 形式で、かつ実在する日付なら UTC 0時の Date を返す。そうでなければ null。 */
function parseCalendarDate(date: string): Date | null {
  const m = DATE_PATTERN.exec(date);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const value = new Date(Date.UTC(y, mo - 1, d));
  if (value.getUTCFullYear() !== y || value.getUTCMonth() !== mo - 1 || value.getUTCDate() !== d) {
    return null;
  }
  return value;
}

/**
 * カレンダー上の日付（YYYY-MM-DD）に日数を足す。
 * UTC の暦日として計算するので、実行環境のタイムゾーンでずれない。
 */
export function addDays(date: string, days: number): string {
  const base = parseCalendarDate(date);
  if (!base) throw new Error(`日付の形式が正しくありません: ${date}`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/** 招待リンク（/auth/accept）の URL を組み立てる。 */
export function buildAcceptUrl(siteUrl: string, hashedToken: string): string {
  const base = siteUrl.replace(/\/+$/, "");
  return `${base}/auth/accept?token_hash=${encodeURIComponent(hashedToken)}&type=invite`;
}

export interface InviteInput {
  email: string;
  displayName: string;
  purpose: "job_hunting" | "other";
  startDate: string | null;
}

export const inviteInputSchema: z.ZodType<InviteInput> = z.object({
  email: z.string().trim().pipe(z.email({ error: "メールアドレスの形式が正しくありません" })),
  displayName: z.string().trim().min(1, { error: "表示名を入力してください" }),
  purpose: z.enum(["job_hunting", "other"], { error: "目的を選んでください" }),
  startDate: z
    .string()
    .refine((s) => parseCalendarDate(s) !== null, { error: "開始日は YYYY-MM-DD 形式で入力してください" })
    .nullable(),
});

/** サーバーと Supabase の時計のずれとして許す幅 */
const CLOCK_SKEW_MS = 5_000;

/**
 * generateLink(type: "invite") は未確認の既存ユーザーを使い回すことがある。
 * user.created_at が呼び出し開始時刻（から時計のずれを引いた時刻）以降なら、この呼び出しで作られたとみなす。
 * 読めないときは false（＝消さない側に倒す）。
 */
export function isUserCreatedSince(createdAt: string | undefined, startedAtMs: number): boolean {
  if (!createdAt) return false;
  const created = Date.parse(createdAt);
  if (Number.isNaN(created)) return false;
  return created >= startedAtMs - CLOCK_SKEW_MS;
}
