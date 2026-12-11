import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import type { Assignment } from "@/lib/content/schema";
import { summarizeProgress } from "@/lib/progress";

// JudgeForm がサーバーアクションを読むので、DB に触れない形に差しかえる
vi.mock("@/app/mentor/learners/[id]/actions", () => ({ judgeCriterion: vi.fn(async () => ({ ok: true })) }));

const { ExtraAssignmentsSection, extraAssignmentRows } = await import("@/app/_components/extra-assignments");
const { MentorAssignmentItem } = await import("@/app/mentor/learners/[id]/assignment-item");

/** 発展課題の画面の部品のテスト（設計書 2026-12-11 D3・D5）。課題はテストの中だけで作る */
function extra(id: string, afterDay: number, order = 0): Assignment {
  return {
    id,
    title: `発展${id}`,
    day: afterDay,
    order,
    points: 10,
    statement: "s",
    reflectionPrompt: "r",
    writeIn: "html",
    lesson: id,
    starter: { html: "", css: "", js: "" },
    criteria: [],
    track: "extra",
    afterDay,
    contentVersion: "v",
  };
}

describe("ExtraAssignmentsSection（課題一覧・ホーム）", () => {
  test("発展課題が無ければ何も出さない", () => {
    expect(renderToStaticMarkup(<ExtraAssignmentsSection extras={[]} byId={{}} />)).toBe("");
  });

  test("「発展（任意）」の見出し・おすすめ・提出済みなら最高点を出す", () => {
    const extras = [extra("ext-05-filter", 13), extra("ext-01-grid", 8)];
    const { byId } = summarizeProgress(extras, [
      { assignment_id: "ext-05-filter", score: 8, max_score: 10, status: "graded", created_at: "2026-12-11T00:00:00Z" },
    ]);
    const html = renderToStaticMarkup(<ExtraAssignmentsSection extras={extras} byId={byId} />);
    expect(html).toContain("発展（任意）");
    expect(html).toContain('href="/assignments/ext-01-grid"');
    expect(html).toContain("おすすめ: 8日目のあと");
    expect(html).toContain("おすすめ: 13日目のあと・最高点 8/10・提出1回");
    // おすすめの開始日の順
    expect(html.indexOf("ext-01-grid")).toBeLessThan(html.indexOf("ext-05-filter"));
    // 未提出の行には点を出さない
    expect(html).not.toContain("未提出");
  });

  test("行は after_day → order → id の順", () => {
    const rows = extraAssignmentRows([extra("b", 8, 1), extra("c", 8, 0), extra("a", 12, 0)], {});
    expect(rows.map((r) => r.id)).toEqual(["c", "b", "a"]);
    expect(rows.every((r) => r.score === null)).toBe(true);
  });
});

describe("MentorAssignmentItem（メンターの学習者ページ）", () => {
  test("発展課題の提出・考察・判定のフォームを、必須と同じ部品で出す", () => {
    const html = renderToStaticMarkup(
      <ul>
        <MentorAssignmentItem
          title="発展ext-05-filter（おすすめ: 13日目のあと）"
          progress="最高点 6/10（暫定）・提出1回"
          draft={undefined}
          submissions={[
            {
              id: "sub-extra-1",
              assignment_id: "ext-05-filter",
              created_at: "2026-12-11T03:00:00Z",
              score: 6,
              max_score: 10,
              status: "partial",
              reflection: "1000円以上だけを残すので filter にしました",
              html: "<ul id=\"list\"></ul>",
              css: "",
              js: "const big = expenses.filter((e) => e.price >= 1000);",
              judgments: [
                {
                  criterionId: "reflection",
                  condition: "考察が書けている",
                  explain: "なぜそう書いたかを書きます",
                  deduct: 4,
                  status: "pending",
                },
              ],
            },
          ]}
        />
      </ul>,
    );
    expect(html).toContain("発展ext-05-filter（おすすめ: 13日目のあと）");
    expect(html).toContain("最高点 6/10（暫定）・提出1回");
    expect(html).toContain("1000円以上だけを残すので filter にしました");
    expect(html).toContain("expenses.filter");
    // 考察の判定フォーム（JudgeForm）が出ている
    expect(html).toContain("考察が書けている");
    expect(html).toMatch(/<form|<button/);
  });

  test("提出が無ければ「まだ提出がありません。」", () => {
    const html = renderToStaticMarkup(
      <ul>
        <MentorAssignmentItem title="発展" progress="未提出" draft={undefined} submissions={[]} />
      </ul>,
    );
    expect(html).toContain("まだ提出がありません。");
  });
});
