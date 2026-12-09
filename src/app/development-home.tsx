import Link from "next/link";

/** remainingDaysLabel の結果を1行の文にする（「未設定」だけでは何のことか分からないので補う）。 */
export function remainingLine(label: string): string {
  return label === "未設定" ? "残り日数: 未設定" : label;
}

export interface DevelopmentHomeProps {
  /** 次にレビューを受けるフェーズ。全部済んでいれば null */
  next: { id: string; title: string } | null;
  /** remainingDaysLabel の結果 */
  remaining: string;
  phases: { id: string; title: string; label: string }[];
}

/** ホームの「開発期」の欄（開発期の学習者に、「今日やること」の代わりに出す） */
export function DevelopmentHome({ next, remaining, phases }: DevelopmentHomeProps) {
  return (
    <section aria-labelledby="development" className="space-y-4">
      <h2 id="development" className="section-title">
        開発期
      </h2>
      {next ? (
        <p>
          <Link
            href={`/development/${next.id}`}
            className="text-lg font-bold text-link underline underline-offset-4"
          >
            次は{next.title}
          </Link>
        </p>
      ) : (
        <div className="space-y-2">
          <p>4つのフェーズのレビューをすべて受けました。ここからは、アプリのコードを書きます</p>
          <p>
            <Link
              href="/development/project"
              className="text-lg font-bold text-link underline underline-offset-4"
            >
              実装へ
            </Link>
          </p>
          <p>
            <Link href="/development/retro" className="text-link underline underline-offset-4">
              振り返りを書く
            </Link>
            <span className="meta ml-2">（プロジェクトを一度「保存（版にする）」したあとに書けます）</span>
          </p>
        </div>
      )}
      <p className="meta">{remainingLine(remaining)}</p>
      <ol className="panel divide-y divide-line">
        {phases.map((p, i) => (
          <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-2">
            <Link href={`/development/${p.id}`} className="text-link underline underline-offset-4">
              {i + 1}. {p.title}
            </Link>
            <span className="meta">{p.label}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
