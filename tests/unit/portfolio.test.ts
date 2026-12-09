import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { describe, expect, test } from "vitest";
import {
  buildPortfolioMarkdown,
  embedMarkdown,
  escapeCell,
  escapeInline,
  latestArtifacts,
  NOT_WRITTEN,
  portfolioFileName,
  PORTFOLIO_PHASES,
  scoreDayLabel,
  versionSummary,
  type PortfolioData,
} from "@/lib/portfolio";
import { ArtifactMarkdown } from "@/app/portfolio/artifact-markdown";
import { getPhase, PHASE_IDS } from "@/lib/content/phase";

const empty: PortfolioData = {
  displayName: "ゆき",
  artifacts: [],
  stumbles: [],
  scores: [],
  publicUrl: null,
  versionDates: [],
  now: new Date("2026-12-09T03:00:00Z"),
};

/** 表の行を、\ で打ち消されていない | で分ける */
function cells(row: string): string[] {
  return row
    .split(/(?<!\\)\|/)
    .slice(1, -1)
    .map((c) => c.trim());
}

describe("portfolioFileName", () => {
  test("日本時間の日付を使う", () => {
    expect(portfolioFileName(new Date("2026-12-09T03:00:00Z"))).toBe("codeship-portfolio-20261209.md");
  });

  test("日本時間 0:00 をまたぐと次の日になる", () => {
    expect(portfolioFileName(new Date("2026-12-09T14:59:59Z"))).toBe("codeship-portfolio-20261209.md");
    expect(portfolioFileName(new Date("2026-12-09T15:00:00Z"))).toBe("codeship-portfolio-20261210.md");
  });

  test("ファイル名に使えない文字を含まない", () => {
    expect(portfolioFileName(new Date("2026-01-02T00:00:00Z"))).toMatch(/^codeship-portfolio-\d{8}\.md$/);
  });
});

describe("escapeInline / escapeCell", () => {
  test("|・`・#・改行を打ち消す", () => {
    expect(escapeInline("a|b `c` #d\ne")).toBe("a\\|b \\`c\\` \\#d e");
  });

  test("行頭の箇条書き・番号を打ち消す", () => {
    expect(escapeInline("- x")).toBe("\\- x");
    expect(escapeInline("1. x")).toBe("1\\. x");
    expect(escapeInline("ふつうの文。2-3")).toBe("ふつうの文。2-3");
  });

  test("セルの中の改行は <br> にする", () => {
    expect(escapeCell("1行目\n\n2行目|x")).toBe("1行目<br>2行目\\|x");
  });

  test("< と & と \\ も打ち消す（HTML や実体参照として読まれない）", () => {
    expect(escapeInline("<b>&amp;\\")).toBe("\\<b\\>\\&amp;\\\\");
  });
});

describe("embedMarkdown", () => {
  test("書いたままの文を、コードブロックで囲む", () => {
    expect(embedMarkdown("# 企画\r\n本文\n\n")).toBe("```markdown\n# 企画\n本文\n```");
  });

  test("囲みは、本文の中のどのバッククォートの並びより長い", () => {
    expect(embedMarkdown("```js\nx\n```")).toBe("````markdown\n```js\nx\n```\n````");
    expect(embedMarkdown("a ````` b")).toBe("``````markdown\na ````` b\n``````");
  });
});

describe("latestArtifacts / versionSummary", () => {
  test("フェーズごとに一番新しい版を使い、無いフェーズは null", () => {
    const view = latestArtifacts([
      { phase: "plan", body: "古い", created_at: "2026-12-01T00:00:00Z" },
      { phase: "plan", body: "新しい", created_at: "2026-12-02T00:00:00Z" },
      { phase: "retro", body: "振り返り", created_at: "2026-12-08T16:00:00Z" },
      { phase: "design", body: "   ", created_at: "2026-12-02T00:00:00Z" },
    ]);
    expect(view.map((v) => v.id)).toEqual(["plan", "requirements", "design", "tasks", "retro"]);
    expect(view[0]).toMatchObject({ body: "新しい", savedOn: "2026/12/02" });
    expect(view[1].body).toBeNull();
    expect(view[2].body).toBeNull();
    // UTC 16:00 は日本時間で翌日
    expect(view[4]).toMatchObject({ body: "振り返り", savedOn: "2026/12/09" });
  });

  test("版の数と、最初と最後の日（日本時間）", () => {
    expect(versionSummary([])).toEqual({ count: 0, period: null });
    expect(versionSummary(["2026-12-05T01:00:00Z"])).toEqual({ count: 1, period: "2026/12/05" });
    expect(
      versionSummary(["2026-12-08T15:00:00Z", "2026-12-01T00:00:00Z", "2026-12-03T00:00:00Z"]),
    ).toEqual({ count: 3, period: "2026/12/01 〜 2026/12/09" });
  });
});

describe("buildPortfolioMarkdown", () => {
  test("何も無くても、すべての節に「まだ」の文が入る", () => {
    const md = buildPortfolioMarkdown(empty);
    expect(md).toContain("# ゆきさんのポートフォリオ");
    for (const title of ["企画", "要件定義", "設計", "タスク分解", "振り返り"]) {
      expect(md).toContain(`## ${title}\n\n${NOT_WRITTEN}\n`);
    }
    expect(md).toContain("- 公開 URL: 公開していません");
    expect(md).toContain("- 保存した版: 0個");
    expect(md).toContain("- 期間: まだ保存した版がありません");
    expect(md).toContain("## つまずき記録\n\nまだ記録がありません");
    expect(md).toContain("## 基礎期の点数\n\n課題がありません");
  });

  test("公開 URL・版・成果物を入れる", () => {
    const md = buildPortfolioMarkdown({
      ...empty,
      publicUrl: "https://apps.example.com/p/abcdefghijklmnopqrstuv/",
      versionDates: ["2026-12-01T00:00:00Z", "2026-12-07T00:00:00Z"],
      artifacts: [{ phase: "plan", body: "# シフト管理\n困りごと", created_at: "2026-12-01T00:00:00Z" }],
    });
    expect(md).toContain("- 公開 URL: <https://apps.example.com/p/abcdefghijklmnopqrstuv/>");
    expect(md).toContain("- 保存した版: 2個");
    expect(md).toContain("- 期間: 2026/12/01 〜 2026/12/07");
    expect(md).toContain("## 企画\n\n最後に保存した日: 2026/12/01\n\n```markdown\n# シフト管理\n困りごと\n```\n");
  });

  test("点数の表: | や ` や # や改行を含む題名でも列の数が変わらない", () => {
    const md = buildPortfolioMarkdown({
      ...empty,
      scores: [
        { day: 1, title: "a | b `c` #d\ne", bestScore: 8, maxScore: 10, latestStatus: "graded", attempts: 2 },
        { day: 2, title: "未提出の課題", bestScore: null, maxScore: 10, latestStatus: null, attempts: 0 },
      ],
    });
    const rows = md.split("\n").filter((l) => l.startsWith("| "));
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(cells(row)).toHaveLength(3);
    expect(rows[1]).toBe("| 1日目 | a \\| b \\`c\\` \\#d<br>e | 最高点 8/10・提出2回 |");
    expect(rows[2]).toBe("| 2日目 | 未提出の課題 | 未提出 |");
  });

  test("点数の表: 0日目は画面と同じく「はじめに」", () => {
    const md = buildPortfolioMarkdown({
      ...empty,
      scores: [{ day: 0, title: "はじめての課題", bestScore: 2, maxScore: 2, latestStatus: "graded", attempts: 1 }],
    });
    expect(md).toContain("| はじめに | はじめての課題 |");
    expect(scoreDayLabel(0)).toBe("はじめに");
    expect(scoreDayLabel(3)).toBe("3日目");
  });

  test("つまずき: 題名の記号と、複数行の本文を壊さない", () => {
    const md = buildPortfolioMarkdown({
      ...empty,
      displayName: "# ゆき",
      stumbles: [
        {
          occurredOn: "2026-12-03",
          title: "## `flex` が|効かない",
          whatHappened: "横に並ばない\n# 見出しではない\n- 箇条書きでもない",
          whatTried: "",
          externalAi: "```\ncode",
          resolution: "",
          resolved: false,
        },
      ],
    });
    expect(md.startsWith("# \\# ゆきさんのポートフォリオ\n")).toBe(true);
    expect(md).toContain("### 2026/12/03 \\#\\# \\`flex\\` が\\|効かない（未解決）\n");
    expect(md).toContain("- 何が起きた？: 横に並ばない\\\n  \\# 見出しではない\\\n  \\- 箇条書きでもない\n");
    expect(md).toContain("- 何を試した？: （なし）\n");
    expect(md).toContain("- ChatGPT など外部のAIに聞いたこと: \\`\\`\\`\\\n  code\n");
    // 学習者の文から始まる見出し・コードブロックは無い
    const headings = md.split("\n").filter((l) => /^#{1,6} /.test(l));
    expect(headings).toEqual([
      "# \\# ゆきさんのポートフォリオ",
      "## アプリ",
      "## 企画",
      "## 要件定義",
      "## 設計",
      "## タスク分解",
      "## 振り返り",
      "## つまずき記録",
      "### 2026/12/03 \\#\\# \\`flex\\` が\\|効かない（未解決）",
      "## 基礎期の点数",
    ]);
    expect(md.split("\n").some((l) => /^\s*```/.test(l))).toBe(false);
  });
});

/** GFM（react-markdown + remark-gfm）で読んだときの h1〜h3 の文字 */
function headingsOf(md: string): string[] {
  const html = renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, md));
  return [...html.matchAll(/<h([1-3])>(.*?)<\/h\1>/g)].map((m) => `h${m[1]} ${m[2]}`);
}

const SECTIONS = [
  "h1 ゆきさんのポートフォリオ",
  "h2 アプリ",
  "h2 企画",
  "h2 要件定義",
  "h2 設計",
  "h2 タスク分解",
  "h2 振り返り",
  "h2 つまずき記録",
  "h2 基礎期の点数",
];

describe("書き出した Markdown を GFM で読んでも、節が飲み込まれない", () => {
  const probes: [string, string][] = [
    ["1行のインラインコード", "インストールは\n```npm install```\nで行う"],
    ["箇条書きの中の閉じていないコードブロック", "- 手順\n  ```js\n  x"],
    ["閉じていないコードブロック", "```js\nconst a = 1;"],
    ["チルダのコードブロック", "~~~\nx"],
    ["閉じていない HTML コメント", "<!-- あとで書く"],
    ["行頭の <script", "<script> タグで読み込む"],
    ["行頭の <pre と <style", "<pre>\n<style>"],
    ["<? や <![CDATA[", "<?xml\n<![CDATA[ x"],
    ["Setext の見出し", "背景\n===\n理由\n---"],
    ["# の見出し", "# 大見出し\n## 中見出し"],
    ["長いバッククォート", "``````\nx"],
    ["表", "| 日 | やること | できたと分かること |\n|---|---|---|\n| 1 | a | b |"],
  ];

  for (const [name, body] of probes) {
    test(name, () => {
      const md = buildPortfolioMarkdown({
        ...empty,
        artifacts: ["plan", "requirements", "design", "tasks", "retro"].map((phase) => ({
          phase,
          body,
          created_at: "2026-12-01T00:00:00Z",
        })),
        stumbles: [
          {
            occurredOn: "2026-12-03",
            title: "<!-- x",
            whatHappened: "<script>\n```js",
            whatTried: "",
            externalAi: "",
            resolution: "",
            resolved: true,
          },
        ],
        scores: [{ day: 1, title: "<!-- a | b", bestScore: 1, maxScore: 2, latestStatus: "graded", attempts: 1 }],
      });
      expect(headingsOf(md)).toEqual([...SECTIONS.slice(0, 8), "h3 2026/12/03 &lt;!-- x", SECTIONS[8]]);
      // 最後の表も表のまま
      const html = renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, md));
      expect(html).toContain("<td>&lt;!-- a | b</td>");
    });
  }
});

describe("PORTFOLIO_PHASES", () => {
  // portfolio.ts はクライアントからも読むので PHASE_IDS を import できない。ずれたらここで気づく
  test("PHASE_IDS と同じ順で、見出しは getPhase の title と同じ", () => {
    expect(PORTFOLIO_PHASES.map((p) => p.id)).toEqual([...PHASE_IDS]);
    for (const p of PORTFOLIO_PHASES) expect(p.title).toBe(getPhase(p.id as (typeof PHASE_IDS)[number]).title);
  });
});

describe("ArtifactMarkdown", () => {
  test("成果物の見出しを h3 以下に下げる（ページの h1・h2 と並ばない）", () => {
    const html = renderToStaticMarkup(
      createElement(ArtifactMarkdown, { body: "# 振り返り\n\n## よかった\n\n### 細かく\n\n#### さらに\n\n本文" }),
    );
    expect(html).not.toMatch(/<h[12][ >]/);
    expect(html).toContain(">振り返り</h3>");
    expect(html).toContain(">よかった</h4>");
    expect(html).toContain(">細かく</h5>");
    expect(html).toContain(">さらに</h6>");
  });

  test("生の HTML は描画しない", () => {
    const html = renderToStaticMarkup(createElement(ArtifactMarkdown, { body: "<script>x</script>" }));
    expect(html).not.toContain("<script>");
  });
});
