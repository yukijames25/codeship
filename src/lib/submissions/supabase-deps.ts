import "server-only";
import { getAssignment } from "@/lib/content/load";
import { tokyoDayRange } from "@/lib/dates";
import type { PreviousSubmission } from "@/lib/grading/reflection-plan";
import { gradeReflection } from "@/lib/grading/reflection-service";
import { countReflectionAiToday, createReflectionServiceDeps } from "@/lib/grading/reflection-store";
import { reviewConfig } from "@/lib/review/client";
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
    // 写す判断（設計書 §8.3）に要る 4 列だけを読む。insert の前に呼ばれるので、今回の提出は含まない
    async findLatestSubmission(userId, assignmentId): Promise<PreviousSubmission | null> {
      const { data, error } = await admin
        .from("submissions")
        .select("id, content_version, reflection, judgments")
        .eq("user_id", userId)
        .eq("assignment_id", assignmentId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle<{ id: string; content_version: string; reflection: string; judgments: unknown }>();
      if (error) throw new Error(`直前の提出を読めませんでした: ${error.code} ${error.message}`);
      if (!data) return null;
      return {
        id: data.id,
        contentVersion: data.content_version,
        reflection: data.reflection,
        judgments: data.judgments,
      };
    },
    countReflectionAiToday: (userId, todayTokyo) => countReflectionAiToday(admin, userId, todayTokyo),
    gradeReflection: (input) => gradeReflection(createReflectionServiceDeps(), input),
    hasAiKey: () => Boolean(reviewConfig(process.env).key),
  };
}
