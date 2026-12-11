import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ProjectSection } from "@/app/mentor/learners/[id]/project-section";

// 公開を止めるボタンが読むサーバーの処理（server-only）は、ここでは動かさない
vi.mock("@/app/mentor/learners/[id]/actions", () => ({ unpublishLearnerProject: vi.fn() }));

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

  it("版がまだ無くても、自動保存された書きかけを文字のまま出す", () => {
    const html = renderToStaticMarkup(
      <ProjectSection
        project={{ name: "x" }}
        versions={[]}
        latestFiles={null}
        workingFiles={{ "index.html": "<script>alert(1)</script>", "app.js": "let a = 1;" }}
        workingUpdatedAt="2026-12-05T00:00:00Z"
        publishedUrl={null}
      />,
    );
    expect(html).toContain("まだ版がありません");
    expect(html).toMatch(/<h3[^>]*>書きかけ（自動保存 ・ 最終更新 <time[^>]*>[^<]+<\/time>）<\/h3>/);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("let a = 1;");
    expect(html).not.toContain("<script>");
  });

  it("書きかけが最新の版と同じ中身なら、重ねて出さない（キーの順番は見ない）", () => {
    const html = renderToStaticMarkup(
      <ProjectSection
        project={{ name: "x" }}
        versions={versions}
        latestFiles={{ "index.html": "<p>a</p>", "style.css": "a{}" }}
        workingFiles={{ "style.css": "a{}", "index.html": "<p>a</p>" }}
        workingUpdatedAt="2026-12-05T00:00:00Z"
        publishedUrl={null}
      />,
    );
    expect(html).not.toContain("書きかけ");
    expect(html).toContain("最新の版のファイル");
  });

  it("書きかけが最新の版と違えば、両方を出す", () => {
    const html = renderToStaticMarkup(
      <ProjectSection
        project={{ name: "x" }}
        versions={versions}
        latestFiles={{ "index.html": "<p>old</p>" }}
        workingFiles={{ "index.html": "<p>new</p>" }}
        workingUpdatedAt="2026-12-05T00:00:00Z"
        publishedUrl={null}
      />,
    );
    expect(html).toContain("書きかけ（自動保存");
    expect(html).toContain("&lt;p&gt;new&lt;/p&gt;");
    expect(html).toContain("&lt;p&gt;old&lt;/p&gt;");
  });

  it("書きかけに文字でない中身があっても落ちず、そのファイルは出さないと書く", () => {
    const html = renderToStaticMarkup(
      <ProjectSection
        project={{ name: "x" }}
        versions={[]}
        latestFiles={null}
        workingFiles={{ "index.html": "<p>ok</p>", "app.js": { evil: true } as never }}
        publishedUrl={null}
      />,
    );
    expect(html).toContain("書きかけ（自動保存）");
    expect(html).toContain("&lt;p&gt;ok&lt;/p&gt;");
    expect(html).toContain("文字ではない中身なので表示しません");
  });

  it("書きかけの形がおかしい（オブジェクトでない）なら、書きかけは出さない", () => {
    const html = renderToStaticMarkup(
      <ProjectSection
        project={{ name: "x" }}
        versions={[]}
        latestFiles={null}
        workingFiles={"oops" as never}
        publishedUrl={null}
      />,
    );
    expect(html).toContain("まだ版がありません");
    expect(html).not.toContain("書きかけ");
  });
  it("公開中なら、メンターが公開を止めるボタンを出す", () => {
    const html = renderToStaticMarkup(
      <ProjectSection
        project={{ name: "わたしのアプリ" }}
        versions={versions}
        latestFiles={null}
        publishedUrl="https://pub.example/p/abc/"
        learnerId="11111111-1111-4111-8111-111111111111"
      />,
    );
    expect(html).toContain("公開を止める");
  });

  it("公開していなければ、公開を止めるボタンは出さない", () => {
    const html = renderToStaticMarkup(
      <ProjectSection
        project={{ name: "わたしのアプリ" }}
        versions={versions}
        latestFiles={null}
        publishedUrl={null}
        learnerId="11111111-1111-4111-8111-111111111111"
      />,
    );
    expect(html).not.toContain("公開を止める");
  });
});
