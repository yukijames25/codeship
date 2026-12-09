import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 課題 YAML・解説 Markdown・フェーズ YAML・プロジェクトのひな形は実行時に fs で読むので、トレースに明示的に含める
  outputFileTracingIncludes: { "/*": ["./content/assignments/**/*", "./content/lessons/**/*", "./content/phases/**/*", "./content/project-templates/**/*"] },
  async headers() {
    return [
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
