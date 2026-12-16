import Link from "next/link";
import type { PhaseId } from "@/lib/content/phase";

/** レビューのあとに直して、まだその版のレビューを受けていないときの帯の文（D2） */
export const CHANGED_NOT_REVIEWED = "直した版は、まだレビューを受けていません。保存したら「AI にレビューしてもらう」を押しましょう";

/** 全段階に出す「あとから変えたくなったら」の文（D4） */
export const CHANGE_LATER_POINTS = [
  "レビューを受けたあとでも、書いた文章は直せます。直したら「保存」して、もう一度「AI にレビューしてもらう」を押します。前の版とレビューは消えずに残ります。",
  "直したら、後ろの段階に合わないところがないか見直します。たとえば企画を直したら、要件定義・設計・タスク分解を見直します。企画〜タスク分解の画面には、前の段階を直したことが出ます。",
  "作る範囲を大きく変えるときや、残り日数に収まらなくなりそうなときは、先にメンターに相談しましょう。",
] as const;

/** 「あとから変えたくなったら」の節（D4）。書き方の下に置く */
export function ChangeLaterGuide() {
  return (
    <section aria-labelledby="change-later-heading">
      <h2 id="change-later-heading" className="section-title">
        あとから変えたくなったら
      </h2>
      <ul className="list-disc space-y-1 pl-6 text-prose">
        {CHANGE_LATER_POINTS.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </section>
  );
}

/**
 * この段階を保存したあとに、前の段階が直されたことの知らせ（D3）。直された段階が無ければ何も出さない。
 * changed は changedBefore の結果（PHASE_IDS の順）、titleOf は段階の名前を引く。
 */
export function ChangedBeforeNotice({
  changed,
  currentTitle,
  titleOf,
}: {
  changed: PhaseId[];
  currentTitle: string;
  titleOf: (id: PhaseId) => string;
}) {
  if (changed.length === 0) return null;
  const names = changed.map(titleOf).join("・");
  return (
    <div className="panel border-l-4 border-l-warn px-4 py-3">
      <p>
        {names}を、この{currentTitle}を保存したあとに直しました。合わせて直すところがないか見直しましょう
      </p>
      <p className="mt-1 flex flex-wrap gap-x-4">
        {changed.map((id) => (
          <Link key={id} href={`/development/${id}`} className="text-link underline underline-offset-4">
            {titleOf(id)}を見る
          </Link>
        ))}
      </p>
    </div>
  );
}
