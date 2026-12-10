import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { REFLECTION_AI_RETRY_WINDOW_DAYS } from "@/config/limits";
import { getAssignment } from "@/lib/content/load";
import { getMistakeBank } from "@/lib/content/mistake";
import { reviewConfig } from "@/lib/review/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { countAiTriesToday } from "./ai-tries";
import { requestReflectionVerdicts } from "./reflection-client";
import type { CasGuard, ReflectionRow, ReflectionServiceDeps } from "./reflection-service";

const DAY_MS = 86_400_000;

/** gradeReflection が読む列（設計書 §9.2-1） */
const ROW_COLUMNS =
  "id, user_id, assignment_id, content_version, html, css, js, reflection, judgments, score, max_score, status, created_at";

interface DbRow {
  id: string;
  user_id: string;
  assignment_id: string;
  content_version: string;
  html: string;
  css: string;
  js: string;
  reflection: string;
  judgments: unknown;
  score: number;
  max_score: number;
  status: string;
  created_at: string;
}

/**
 * 比べて書く条件（§9.1）。考察の判定 1 つ分の小さい値だけを JSON の矢印のフィルタで比べる。
 * judgments 全体は URL に入れない。
 */
export function casFilters(guards: CasGuard[]): { column: string; op: "eq" | "is"; value: string | null }[] {
  const out: { column: string; op: "eq" | "is"; value: string | null }[] = [
    { column: "status", op: "eq", value: "partial" },
  ];
  for (const g of guards) {
    const at = `judgments->${g.index}`;
    out.push({ column: `${at}->>criterionId`, op: "eq", value: g.criterionId });
    out.push({ column: `${at}->>status`, op: "eq", value: "pending" });
    out.push(
      g.prevRev === null
        ? { column: `${at}->>aiRev`, op: "is", value: null }
        : { column: `${at}->>aiRev`, op: "eq", value: String(g.prevRev) },
    );
  }
  return out;
}

/**
 * 今日（日本時間）の考察の AI 採点の数えた試行を、この人（mine）と全員（all）に分けて数える（§8.2）。
 * 今日の始まりの REFLECTION_AI_RETRY_WINDOW_DAYS 日前からの全員の行を 1 回で（1,000 行を超えても全部）読む。
 */
export async function countReflectionAiToday(
  admin: SupabaseClient,
  userId: string,
  todayTokyo: string,
): Promise<{ mine: number; all: number }> {
  const dayStart = Date.parse(`${todayTokyo}T00:00:00+09:00`);
  const since = new Date(dayStart - REFLECTION_AI_RETRY_WINDOW_DAYS * DAY_MS).toISOString();
  const { data, error } = await fetchAllRows<{ user_id: string; judgments: unknown }>((from, to) =>
    admin
      .from("submissions")
      .select("user_id, judgments")
      .gte("created_at", since)
      .order("created_at")
      .order("id")
      .range(from, to),
  );
  if (error) throw new Error(`考察の採点の回数を数えられませんでした: ${error.code} ${error.message}`);
  return countAiTriesToday(data, userId, todayTokyo);
}

/** gradeReflection の本番用の依存（service role）。呼び出し側は userId にセッションの値だけを渡す */
export function createReflectionServiceDeps(): ReflectionServiceDeps {
  const admin = createSupabaseAdminClient();
  return {
    async loadRow(id, userId): Promise<ReflectionRow | null> {
      const { data, error } = await admin
        .from("submissions")
        .select(ROW_COLUMNS)
        .eq("id", id)
        .eq("user_id", userId)
        .maybeSingle<DbRow>();
      if (error) throw new Error(`提出を読めませんでした: ${error.code} ${error.message}`);
      if (!data) return null;
      return {
        id: data.id,
        userId: data.user_id,
        assignmentId: data.assignment_id,
        contentVersion: data.content_version,
        html: data.html,
        css: data.css,
        js: data.js,
        reflection: data.reflection,
        judgments: data.judgments,
        score: data.score,
        maxScore: data.max_score,
        status: data.status,
        createdAt: data.created_at,
      };
    },
    async latestSubmissionId(userId, assignmentId) {
      const { data, error } = await admin
        .from("submissions")
        .select("id")
        .eq("user_id", userId)
        .eq("assignment_id", assignmentId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle<{ id: string }>();
      if (error) throw new Error(`最新の提出を読めませんでした: ${error.code} ${error.message}`);
      return data?.id ?? null;
    },
    countReflectionAiToday: (userId, todayTokyo) => countReflectionAiToday(admin, userId, todayTokyo),
    async compareAndSet(id, userId, guards, next) {
      let q = admin
        .from("submissions")
        .update({ judgments: next.judgments, score: next.score, status: next.status })
        .eq("id", id)
        .eq("user_id", userId);
      for (const f of casFilters(guards)) {
        q = f.op === "is" ? q.is(f.column, null) : q.eq(f.column, f.value);
      }
      const { data, error } = await q.select("id");
      if (error) throw new Error(`考察の採点を保存できませんでした: ${error.code} ${error.message}`);
      return (data ?? []).length > 0;
    },
    getAssignment,
    getMistakeBank: (assignmentId) => getMistakeBank(assignmentId),
    judge: (input) => requestReflectionVerdicts(input),
    hasKey: Boolean(reviewConfig(process.env).key),
    now: () => new Date(),
  };
}
