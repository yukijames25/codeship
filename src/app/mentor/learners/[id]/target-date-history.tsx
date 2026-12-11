import { TargetDateHistoryList, type TargetDateChange } from "@/app/target-date/target-date-section";

/** メンター画面の「終了日を延ばした記録」。0 件なら何も出さない。延ばすフォームは出さない。 */
export function MentorTargetDateHistory({ history, error }: { history: TargetDateChange[]; error: boolean }) {
  if (error) {
    return (
      <p role="alert" className="text-ng">
        終了日を延ばした記録を読めませんでした。
      </p>
    );
  }
  if (history.length === 0) return null;
  return (
    <details className="space-y-2">
      <summary className="cursor-pointer">{`終了日を延ばした回数: ${history.length}回（新しい順）`}</summary>
      <TargetDateHistoryList history={history} />
    </details>
  );
}
