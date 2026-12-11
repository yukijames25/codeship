import { loadAllAssignments, loadExtraAssignments } from "@/lib/content/load";
import { loadAllLessons } from "@/lib/content/lesson";
import { buildCourse } from "@/lib/course";
import {
  sortAssignments,
  summarizeProgress,
  type SubmissionSummaryRow,
} from "@/lib/progress";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** ログイン中ユーザー自身の提出だけを集計する（メンターでも全員分は数えない）。 */
export async function loadMyProgress(userId: string) {
  const assignments = sortAssignments(loadAllAssignments());
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("submissions")
    .select("assignment_id, score, max_score, status, created_at")
    .eq("user_id", userId)
    .returns<SubmissionSummaryRow[]>();
  if (error) throw new Error(`提出の一覧を読めませんでした: ${error.message}`);
  const lessons = loadAllLessons();
  const course = buildCourse(assignments, lessons);
  // 発展課題（任意）は別に数える。必須の数・次の課題・開発期の開始の条件には入れない（設計書 2026-12-11 D2）
  const extras = loadExtraAssignments();
  const extraById = summarizeProgress(extras, data ?? []).byId;
  return { assignments, lessons, course, extras, extraById, ...summarizeProgress(assignments, data ?? []) };
}
