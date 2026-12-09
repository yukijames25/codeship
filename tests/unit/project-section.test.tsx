import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProjectSection } from "@/app/mentor/learners/[id]/project-section";

const versions = [
  { id: "v2", note: "ボタンを直した", created_at: "2026-12-03T00:00:00Z" },
  { id: "v1", note: "最初の版", created_at: "2026-12-01T00:00:00Z" },
];

describe("ProjectSection", () => {
  it("プロジェクトが無ければ、無いと書く", () => {
    const html = renderToStaticMarkup(
      <ProjectSection project={null} versions={[]} latestFiles={null} publishedUrl={null} />,
    );
    expect(html).toContain("まだプロジェクトはありません");
  });

  it("公開 URL・版の数・ひとこと・ファイルを文字のまま出す", () => {
    const html = renderToStaticMarkup(
      <ProjectSection
        project={{ name: "わたしのアプリ" }}
        versions={versions}
        latestFiles={{ "index.html": "<script>alert(1)</script>", "style.css": "a{}" }}
        publishedUrl="https://pub.example/p/abc/"
      />,
    );
    expect(html).toContain("https://pub.example/p/abc/");
    expect(html).toContain("2版");
    expect(html).toContain("ボタンを直した");
    expect(html).toContain("最初の版");
    expect(html).toContain("index.html");
    expect(html).toContain("style.css");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<iframe");
    expect(html).toContain("whitespace-pre-wrap");
  });

  it("公開していなければ、そう書く。版がまだ無い場合も崩れない", () => {
    const html = renderToStaticMarkup(
      <ProjectSection project={{ name: "x" }} versions={[]} latestFiles={null} publishedUrl={null} />,
    );
    expect(html).toContain("公開していません");
    expect(html).toContain("まだ版がありません");
  });

  it("ファイルの見出しは h3（h2 の下）", () => {
    const html = renderToStaticMarkup(
      <ProjectSection project={{ name: "x" }} versions={versions} latestFiles={{ "index.html": "" }} publishedUrl={null} />,
    );
    expect(html).toMatch(/<h3[^>]*>最新の版のファイル<\/h3>/);
    expect(html).not.toContain("<h4");
  });

  it("最新の版が公開中なら、そう書く", () => {
    const html = renderToStaticMarkup(
      <ProjectSection
        project={{ name: "x" }}
        versions={versions}
        latestFiles={{ "index.html": "" }}
        publishedUrl="https://pub.example/p/abc/"
        publishedVersionId="v2"
      />,
    );
    expect(html).toContain("最新の版（公開中の版）のファイル");
    expect(html).not.toContain("最新の版とは違います");
  });

  it("公開中の版が最新でなければ、最新の版と公開中の版が違うと書き、一覧で公開中の版に印をつける", () => {
    const html = renderToStaticMarkup(
      <ProjectSection
        project={{ name: "x" }}
        versions={versions}
        latestFiles={{ "index.html": "" }}
        publishedUrl="https://pub.example/p/abc/"
        publishedVersionId="v1"
      />,
    );
    expect(html).toMatch(/<h3[^>]*>最新の版のファイル<\/h3>/);
    expect(html).toContain("最新の版とは違います");
    expect(html).toMatch(/最初の版[\s\S]*公開中/);
  });

  it("文字でない中身（DB に直接入れられた形のおかしい版）があっても落ちず、そのファイルは出さないと書く", () => {
    const html = renderToStaticMarkup(
      <ProjectSection
        project={{ name: "x" }}
        versions={versions}
        latestFiles={{ "index.html": "<p>ok</p>", "app.js": { evil: true } as never, "n.js": 1 as never }}
        publishedUrl={null}
      />,
    );
    expect(html).toContain("&lt;p&gt;ok&lt;/p&gt;");
    expect(html).toContain("app.js");
    expect(html).toContain("文字ではない中身なので表示しません");
  });
});
