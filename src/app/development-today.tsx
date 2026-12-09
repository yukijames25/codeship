import Link from "next/link";
import { APP_NO } from "@/lib/development";
import { developmentDay, parseTaskTable, todayRow, type TaskRow } from "@/lib/development-today";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const TASKS_HREF = "/development/tasks";

/** 今日の行を出せなかった理由。 */
export type TodayFallback = "noTasks" | "unreadable" | "outOfRange";

export type DevelopmentTodayViewProps =
  | { kind: "row"; day: number; row: TaskRow }
  | { kind: "fallback"; reason: TodayFallback; day: number | null; lastDay: number | null };

const FALLBACK_TEXT: Record<TodayFallback, string> = {
  noTasks: "タスク分解を書くと、ここに今日やることが出ます",
  unreadable: "タスク分解の表（| 日 | やること | できたと分かること |）が読めませんでした",
  outOfRange: "タスク分解の表に、今日の行がありません",
};

/** ホームの開発期の「今日やること」（表示だけ）。 */
export function DevelopmentTodayView(props: DevelopmentTodayViewProps) {
  return (
    <section aria-labelledby="dev-today" className="space-y-3">
      <h2 id="dev-today" className="section-title">
        今日やること
      </h2>
      {props.kind === "row" ? (
        <div className="panel space-y-3 px-4 py-3">
          <p className="meta">今日（{props.day}日目）</p>
          <div>
            <h3 className="meta">やること</h3>
            <p className="text-lg font-bold break-words">{props.row.todo || "（空欄）"}</p>
          </div>
          <div>
            <h3 className="meta">できたと分かること</h3>
            <p className="break-words">{props.row.done || "（空欄）"}</p>
          </div>
          <p className="text-sm">
            <Link href={TASKS_HREF} className="text-link underline underline-offset-4">
              タスク分解を開く
            </Link>
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {props.day !== null && <p className="meta">今日は開発期の{props.day}日目です</p>}
          <p>
            {FALLBACK_TEXT[props.reason]}
            {props.reason === "outOfRange" && props.lastDay !== null && `（表は${props.lastDay}日目まで）`}
          </p>
          {/* タスク分解がまだ無いとき、タスク分解のページは閉じていることが多いので、リンクは出さない */}
          {props.reason !== "noTasks" && (
            <p>
              <Link href={TASKS_HREF} className="text-link underline underline-offset-4">
                タスク分解を開く
              </Link>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** 開発期に入った日時と、最新のタスク分解の本文から、表示に渡す値を決める。 */
export function todayViewProps(startedAt: string | null, tasksBody: string | null, now: Date): DevelopmentTodayViewProps {
  const day = startedAt ? developmentDay(startedAt, now) : NaN;
  const dayOrNull = Number.isFinite(day) && day >= 1 ? day : null;
  if (tasksBody === null) return { kind: "fallback", reason: "noTasks", day: dayOrNull, lastDay: null };
  const rows = parseTaskTable(tasksBody);
  if (rows === null || rows.length === 0) return { kind: "fallback", reason: "unreadable", day: dayOrNull, lastDay: null };
  const lastDay = Math.max(...rows.map((r) => r.day));
  const row = dayOrNull === null ? null : todayRow(rows, dayOrNull);
  if (!row || dayOrNull === null) return { kind: "fallback", reason: "outOfRange", day: dayOrNull, lastDay };
  return { kind: "row", day: dayOrNull, row };
}

/**
 * ホームで「今日やること」を「開発期」の欄より上に出すか。
 * タスク分解がまだ無いうちは、先に「次は企画」などの案内を見せたいので、下に回す。
 */
export function todayComesFirst(props: DevelopmentTodayViewProps): boolean {
  return props.kind === "row" || props.reason !== "noTasks";
}

/** 読めなくてもホームは出したいので、失敗は null にする。 */
export async function loadTodayInputs(userId: string): Promise<{ startedAt: string | null; tasksBody: string | null }> {
  try {
    const supabase = await createSupabaseServerClient();
    const [profile, tasks] = await Promise.all([
      supabase
        .from("profiles")
        .select("development_started_at")
        .eq("id", userId)
        .maybeSingle<{ development_started_at: string | null }>(),
      supabase
        .from("phase_artifacts")
        .select("body")
        .eq("user_id", userId)
        .eq("app_no", APP_NO)
        .eq("phase", "tasks")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle<{ body: string }>(),
    ]);
    if (profile.error) console.error("development_started_at", profile.error.code, profile.error.message);
    if (tasks.error) console.error("tasks artifact", tasks.error.code, tasks.error.message);
    return {
      startedAt: profile.data?.development_started_at ?? null,
      tasksBody: tasks.data?.body ?? null,
    };
  } catch (e) {
    console.error("development today", e);
    return { startedAt: null, tasksBody: null };
  }
}

