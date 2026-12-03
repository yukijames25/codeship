import "server-only";
import { getAssignment } from "@/lib/content/load";
import { tokyoDayRange } from "@/lib/dates";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { SubmissionDeps } from "./handle";

/**
 * 提出処理の本番用の依存。submissions への insert は学習者に許していないので service role で行う。
 * 呼び出し側は userId にセッションの値だけを渡す。
 */
export function createSubmissionDeps(): SubmissionDeps {
  const admin = createSupabaseAdminClient();
  return {
    getAssignment,
    async countTodaysSubmissions(userId, todayTokyo) {
      const { start, end } = tokyoDayRange(todayTokyo);
      const { count, error } = await admin
        .from("submissions")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .gte("created_at", start)
        .lt("created_at", end);
      if (error) throw new Error(`提出数を数えられませんでした: ${error.code} ${error.message}`);
      return count ?? 0;
    },
    async insertSubmission(row) {
      const { data, error } = await admin
        .from("submissions")
        .insert(row)
        .select("id, created_at")
        .single<{ id: string; created_at: string }>();
      if (error || !data) throw new Error(`提出を保存できませんでした: ${error?.code} ${error?.message}`);
      return { id: data.id, createdAt: data.created_at };
    },
    now: () => new Date(),
  };
}
