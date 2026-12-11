import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 公開ページは /p/<公開ID>/ のように末尾の / が要る（相対パスの style.css などを解決するため）。
  // Next.js の「末尾の / を外す 308」を止め、本体の分は src/proxy.ts で同じ転送をする。
  skipTrailingSlashRedirect: true,
  // 課題 YAML・解説 Markdown・フェーズ YAML・プロジェクトのひな形・間違い方の保存庫（考察の AI 採点の手本と候補）は実行時に fs で読むので、トレースに明示的に含める
  // メンター用の答え（templates/shift-app-answer）は、役割を確かめる作例のページ（/mentor/examples/shift）だけが読むので、そのルートにだけ含める
  outputFileTracingIncludes: {
    "/*": ["./content/assignments/**/*", "./content/lessons/**/*", "./content/phases/**/*", "./content/project-templates/**/*", "./content/mistakes/**/*"],
    "/mentor/examples/**": ["./templates/shift-app-answer/**/*"],
  },
  async headers() {
    return [
      {
        // 本体のページを他サイトの iframe に入れさせない（クリックジャッキング対策）。
        // プレビューは本体が srcdoc の iframe を「置く」側なので影響しない。
        // /p/ は公開ホストの Route Handler（PUBLIC_PAGE_HEADERS）が同じヘッダーを付けるので、重ならないよう外す
        source: "/((?!p/|p$).*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
      {
        // 招待リンクの着地ページ: キャッシュ・検索登録・Referer でトークンが漏れないように
        source: "/auth/accept",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Robots-Tag", value: "noindex" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
