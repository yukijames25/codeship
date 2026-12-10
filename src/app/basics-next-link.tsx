import Link from "next/link";

/** 開発期のホームで、まだ提出していない基礎期の次の課題を1行で案内する。 */
export function BasicsNextLink({ next }: { next: { id: string; title: string; day: number } | null }) {
  if (!next) return null;
  return (
    <p className="mt-4">
      <Link href={`/assignments/${next.id}`} className="text-link underline underline-offset-4">
        基礎期の続き: {next.day}日目 {next.title}
      </Link>
    </p>
  );
}
