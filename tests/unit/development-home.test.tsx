import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DevelopmentHome, developmentRows } from "@/app/development-home";
import { phaseStatusLabel, type PhaseStatus } from "@/lib/development";

const base: PhaseStatus = {
  phase: "plan",
  versions: 0,
  latest: null,
  latestReview: null,
  reviewed: false,
  changedSinceReview: false,
  unlocked: true,
};

const phases = [
  { id: "plan", title: "企画", label: "レビュー済み" },
  { id: "requirements", title: "要件定義", label: "保存済み" },
  { id: "design", title: "設計", label: "未着手" },
  { id: "tasks", title: "タスク分解", label: "未着手" },
  { id: "retro", title: "振り返り", label: "未着手" },
] as const;

const home = (props: Partial<Parameters<typeof DevelopmentHome>[0]> = {}) =>
  renderToStaticMarkup(
    <DevelopmentHome
      next={null}
      remaining="未設定"
      phases={[...phases]}
      projectSaved={false}
      retroReviewed={false}
      {...props}
    />,
  );

/** 番号付きの一覧の行（「1. 企画」など）を、出てくる順に取り出す */
function listedRows(html: string): string[] {
  const ol = html.slice(html.indexOf("<ol"), html.indexOf("</ol>")).replaceAll("<!-- -->", "");
  return [...ol.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(\d+)\. ([^<]+)<\/a>/g)].map((m) => `${m[2]}. ${m[3]} ${m[1]}`);
}

describe("phaseStatusLabel", () => {
  it("未着手 / 保存済み / レビュー済み を返す", () => {
    expect(phaseStatusLabel(base)).toBe("未着手");
    expect(phaseStatusLabel({ ...base, versions: 2 })).toBe("保存済み");
    expect(phaseStatusLabel({ ...base, versions: 2, reviewed: true })).toBe("レビュー済み");
  });
});

describe("developmentRows", () => {
  it("タスク分解と振り返りのあいだに、実装（/development/project）の行を足す", () => {
    const rows = developmentRows([...phases], false);
    expect(rows.map((r) => r.title)).toEqual(["企画", "要件定義", "設計", "タスク分解", "実装", "振り返り"]);
    expect(rows[4]).toMatchObject({ href: "/development/project", label: "未着手" });
    expect(developmentRows([...phases], true)[4].label).toBe("保存済み");
  });
});

describe("DevelopmentHome", () => {
  it("次のフェーズへのリンク・残り日数・各フェーズの状態を出す", () => {
    const html = home({ next: { id: "requirements", title: "要件定義" }, remaining: "残り 30 日" });
    expect(html).toContain("開発期");
    expect(html).toMatch(/href="\/development\/requirements"[^>]*>次は要件定義</);
    expect(html).toContain("残り 30 日");
    for (const p of phases) {
      expect(html).toContain(`href="/development/${p.id}"`);
      expect(html).toContain(p.label);
    }
    expect(html).not.toContain("実装へ");
    expect(html).not.toContain("振り返りを書く");
  });

  it("一覧は 企画 → 要件定義 → 設計 → タスク分解 → 実装 → 振り返り の順に番号を振る", () => {
    expect(listedRows(home({ next: { id: "plan", title: "企画" } }))).toEqual([
      "1. 企画 /development/plan",
      "2. 要件定義 /development/requirements",
      "3. 設計 /development/design",
      "4. タスク分解 /development/tasks",
      "5. 実装 /development/project",
      "6. 振り返り /development/retro",
    ]);
  });

  it("ポートフォリオへのリンクは開発期の欄に出す", () => {
    const html = home({ next: { id: "plan", title: "企画" } });
    expect(html).toMatch(/href="\/portfolio"[^>]*>ポートフォリオを見る</);
    expect(html.indexOf("ポートフォリオを見る")).toBeGreaterThan(html.indexOf("</ol>"));
  });

  it("タスク分解まで済めば、実装へのリンクと振り返りの案内を出す", () => {
    const html = home();
    expect(html).toContain("タスク分解までのレビューをすべて受けました");
    expect(html).not.toContain("4つのフェーズ");
    expect(html).toMatch(/href="\/development\/project"[^>]*>実装へ</);
    expect(html).toMatch(/href="\/development\/retro"[^>]*>振り返りを書く</);
    expect(html.indexOf("実装へ")).toBeLessThan(html.indexOf("振り返りを書く"));
    expect(html).toContain("一度「保存（版にする）」したあとに書けます");
    expect(html).not.toContain("準備中");
    expect(html).not.toContain("次は");
    expect(html).toContain("残り日数: 未設定");
  });

  it("プロジェクトを版にしたあとは、振り返りの「保存したあとに書けます」を出さない", () => {
    const html = home({ projectSaved: true });
    expect(html).toMatch(/href="\/development\/retro"[^>]*>振り返りを書く</);
    expect(html).not.toContain("したあとに書けます");
  });

  it("振り返りのレビューを受けたあとは、ポートフォリオへ案内する", () => {
    const html = home({ projectSaved: true, retroReviewed: true });
    expect(html).toContain("振り返りのレビューも受けました");
    expect(html).not.toContain("タスク分解までのレビューをすべて受けました");
    expect(html).not.toContain("振り返りを書く");
    expect(html).toMatch(/href="\/development\/project"[^>]*>実装を続ける</);
    expect(html.match(/ポートフォリオを見る/g)).toHaveLength(1);
    expect(html.indexOf("ポートフォリオを見る")).toBeLessThan(html.indexOf("<ol"));
  });

  it("計画のレビューを飛ばして振り返りまで済ませても、ポートフォリオへのリンクは消えない", () => {
    const html = home({ next: { id: "design", title: "設計" }, projectSaved: true, retroReviewed: true });
    expect(html).toContain("次は設計");
    expect(html.match(/ポートフォリオを見る/g)).toHaveLength(1);
  });
});
