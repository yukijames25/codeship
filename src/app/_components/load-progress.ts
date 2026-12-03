import { loadAllAssignments } from "@/lib/content/load";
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
  return { assignments, ...summarizeProgress(assignments, data ?? []) };
}
