import Link from "next/link";

// 存在しない URL と、見せないページ（メンター専用など）の両方で同じ文を出す。
// 「ページはあるが見られない」と分かる書き方にしない。
export default function NotFound() {
  return (
    <main className="page max-w-page">
      <p className="mb-4">このページは見つかりませんでした。</p>
      <Link href="/" className="btn btn-secondary">
        ホームにもどる
      </Link>
    </main>
  );
}
