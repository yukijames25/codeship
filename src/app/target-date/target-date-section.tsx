import { dateTimeInTokyo, todayInTokyo } from "@/lib/dates";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { extendMinDate, slashDate } from "@/lib/target-date";
import { ExtendForm } from "./extend-form";

/** 延ばした履歴として出す行の数 */
const HISTORY_LIMIT = 5;

export interface TargetDateChange {
  id: string;
  old_date: string | null;
  new_date: string;
  reason: string;
  created_at: string;
}

export interface TargetDateViewProps {
  targetEndDate: string | null;
  /** 新しい順 */
  history: TargetDateChange[];
  /** 日本時間の今日（YYYY-MM-DD） */
  today: string;
}

/** ホームの「目標の終了日」の欄（表示だけ）。 */
export function TargetDateView({ targetEndDate, history, today }: TargetDateViewProps) {
  return (
    <section aria-labelledby="target-date" className="space-y-4">
      <h2 id="target-date" className="section-title">
        目標の終了日
      </h2>
      <p>{targetEndDate ? `今の終了日: ${slashDate(targetEndDate)}` : "終了日はまだ決まっていません"}</p>
      <ExtendForm minDate={extendMinDate(targetEndDate, today)} />
      {history.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-bold">延ばした記録（新しい順・最大{HISTORY_LIMIT}件）</h3>
          <TargetDateHistoryList history={history} />
        </div>
      )}
    </section>
  );
}

/** 延ばした記録の一覧（表示だけ）。学習者のホームとメンター画面で使う。延ばすフォームは含めない。 */
export function TargetDateHistoryList({ history }: { history: TargetDateChange[] }) {
  return (
    <ul className="panel divide-y divide-line">
      {history.map((h) => (
        <li key={h.id} className="space-y-1 px-4 py-2">
          <p>
            {h.old_date ? slashDate(h.old_date) : "未設定"} → {slashDate(h.new_date)}
          </p>
          <p className="meta">{dateTimeInTokyo(h.created_at)} に変更</p>
          {h.reason && <p className="text-sm break-words whitespace-pre-wrap">理由: {h.reason}</p>}
        </li>
      ))}
    </ul>
  );
}

/** 自分の延ばした履歴（新しい順に最大5件）を読む。読めなくてもホームは出したいので、空にする。 */
async function loadHistory(userId: string): Promise<TargetDateChange[]> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("target_date_changes")
      .select("id, old_date, new_date, reason, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(HISTORY_LIMIT)
      .returns<TargetDateChange[]>();
    if (error) {
      console.error("target_date_changes", error.code, error.message);
      return [];
    }
    return data ?? [];
  } catch (e) {
    console.error("target_date_changes", e);
    return [];
  }
}

export async function TargetDateSection({ userId, targetEndDate }: { userId: string; targetEndDate: string | null }) {
  const history = await loadHistory(userId);
  return <TargetDateView targetEndDate={targetEndDate} history={history} today={todayInTokyo()} />;
}
