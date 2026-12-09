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
  /** PHASE_IDS の順（実装の行はここに含めず、タスク分解のあとに足す） */
  phases: { id: string; title: string; label: string }[];
  /** プロジェクトを一度でも版にしたか（振り返りを書けるか） */
  projectSaved: boolean;
  /** 振り返りのレビューを受けたか */
  retroReviewed: boolean;
}

const LINK = "text-link underline underline-offset-4";
const BIG_LINK = "text-lg font-bold text-link underline underline-offset-4";

type ListRow = { key: string; href: string; title: string; label: string };

/**
 * 番号付きの一覧の行。フェーズ（PHASE_IDS の順）に、タスク分解のあと「実装」の行を足す
 * （企画 → 要件定義 → 設計 → タスク分解 → 実装 → 振り返り の順に見せる）。
 */
export function developmentRows(
  phases: DevelopmentHomeProps["phases"],
  projectSaved: boolean,
): ListRow[] {
  const rows: ListRow[] = [];
  for (const p of phases) {
    rows.push({ key: p.id, href: `/development/${p.id}`, title: p.title, label: p.label });
    if (p.id === "tasks") {
      rows.push({
        key: "project",
        href: "/development/project",
        title: "実装",
        label: projectSaved ? "保存済み" : "未着手",
      });
    }
  }
  return rows;
}

/** ホームの「開発期」の欄 */
export function DevelopmentHome({ next, remaining, phases, projectSaved, retroReviewed }: DevelopmentHomeProps) {
  const rows = developmentRows(phases, projectSaved);
  return (
    <section aria-labelledby="development" className="space-y-4">
      <h2 id="development" className="section-title">
        開発期
      </h2>
      {next ? (
        <p>
          <Link href={`/development/${next.id}`} className={BIG_LINK}>
            次は{next.title}
          </Link>
        </p>
      ) : retroReviewed ? (
        <div className="space-y-2">
          <p>振り返りのレビューも受けました。ここまでの成果は、ポートフォリオにまとまっています</p>
          <p>
            <Link href="/portfolio" className={BIG_LINK}>
              ポートフォリオを見る
            </Link>
          </p>
          <p>
            <Link href="/development/project" className={LINK}>
              実装を続ける
            </Link>
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <p>タスク分解までのレビューをすべて受けました。ここからは、アプリのコードを書きます</p>
          <p>
            <Link href="/development/project" className={BIG_LINK}>
              実装へ
            </Link>
          </p>
          <p>
            <Link href="/development/retro" className={LINK}>
              振り返りを書く
            </Link>
            {!projectSaved && (
              <span className="meta ml-2">（プロジェクトを一度「保存（版にする）」したあとに書けます）</span>
            )}
          </p>
        </div>
      )}
      <p className="meta">{remainingLine(remaining)}</p>
      <ol className="panel divide-y divide-line">
        {rows.map((r, i) => (
          <li key={r.key} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-2">
            <Link href={r.href} className={LINK}>
              {i + 1}. {r.title}
            </Link>
            <span className="meta">{r.label}</span>
          </li>
        ))}
      </ol>
      {(next !== null || !retroReviewed) && (
        <p>
          <Link href="/portfolio" className={LINK}>
            ポートフォリオを見る
          </Link>
        </p>
      )}
    </section>
  );
}
