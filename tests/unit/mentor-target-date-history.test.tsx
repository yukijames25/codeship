import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

const { TargetDateHistoryList } = await import("@/app/target-date/target-date-section");
const { MentorTargetDateHistory } = await import("@/app/mentor/learners/[id]/target-date-history");

const ROWS = [
  {
    id: "a",
    old_date: "2026-12-31",
    new_date: "2027-01-31",
    reason: "課題が<b>おくれた</b>",
    created_at: "2026-12-09T15:30:00Z",
  },
  { id: "b", old_date: null, new_date: "2026-12-31", reason: "", created_at: "2026-12-01T00:00:00Z" },
];

describe("TargetDateHistoryList", () => {
  test("前と後の日付・変えた日時（日本時間）・理由を出す", () => {
    const html = renderToStaticMarkup(<TargetDateHistoryList history={ROWS} />);
    expect(html).toContain("2026/12/31 → 2027/01/31");
    expect(html).toContain("2026/12/10 00:30 に変更");
    expect(html).toContain("未設定 → 2026/12/31");
    // 学習者の書いた理由は文字のまま（HTML として出さない）
    expect(html).toContain("理由: 課題が&lt;b&gt;おくれた&lt;/b&gt;");
    // 延ばすフォームは含めない
    expect(html).not.toContain("<form");
  });
});

describe("MentorTargetDateHistory", () => {
  test("回数と、開くと見える全部の記録を出す（フォームは出さない）", () => {
    const html = renderToStaticMarkup(<MentorTargetDateHistory history={ROWS} error={false} />);
    expect(html).toContain("終了日を延ばした回数: 2回");
    expect(html).toContain("<details");
    expect(html).toContain("2026/12/31 → 2027/01/31");
    expect(html).toContain("未設定 → 2026/12/31");
    expect(html).not.toContain("<form");
  });
  test("0件なら何も出さない", () => {
    expect(renderToStaticMarkup(<MentorTargetDateHistory history={[]} error={false} />)).toBe("");
  });
  test("読めなかったときは短いお知らせだけ", () => {
    const html = renderToStaticMarkup(<MentorTargetDateHistory history={[]} error />);
    expect(html).toContain('role="alert"');
    expect(html).toContain("終了日を延ばした記録を読めませんでした");
  });
});
