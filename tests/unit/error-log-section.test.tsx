import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { ErrorLogSection } from "@/app/mentor/learners/[id]/error-log-section";

describe("メンターの学習者ページ: 最近のエラー", () => {
  test("記録が無ければ欄ごと出さない（テーブルを作る前も同じ）", () => {
    expect(renderToStaticMarkup(<ErrorLogSection rows={[]} />)).toBe("");
  });

  test("日時・どこで・理由を新しい順のまま出す", () => {
    const html = renderToStaticMarkup(
      <ErrorLogSection
        rows={[
          { id: "e2", kind: "hint", detail: "rate_limited", created_at: "2026-12-10T03:00:00Z" },
          { id: "e1", kind: "project_save", detail: "PGRST301 JWT expired", created_at: "2026-12-09T03:00:00Z" },
        ]}
      />,
    );
    expect(html).toContain("最近のエラー");
    expect(html).toContain("AI ヒント");
    expect(html).toContain("プロジェクトの保存");
    expect(html).toContain("rate_limited");
    expect(html).toContain("PGRST301 JWT expired");
    expect(html.indexOf("rate_limited")).toBeLessThan(html.indexOf("JWT expired"));
    expect(html).toContain('dateTime="2026-12-10T03:00:00Z"');
  });

  test("理由は文字のまま出す（HTML として描かない）", () => {
    const html = renderToStaticMarkup(
      <ErrorLogSection rows={[{ id: "e1", kind: "submission", detail: "<b>x</b>", created_at: "2026-12-10T03:00:00Z" }]} />,
    );
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
});
