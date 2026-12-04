import { describe, expect, test } from "vitest";
import { toSubmissionSummary } from "@/lib/submissions/history";

const ok = { criterionId: "a", condition: "c", explain: "e", deduct: 5, status: "ok" };
const violated = { ...ok, criterionId: "b", status: "violated", note: "構文エラー" };

describe("toSubmissionSummary", () => {
  test("保存された判定をそのまま使う", () => {
    const s = toSubmissionSummary({
      id: "s1",
      created_at: "2026-12-03T00:00:00Z",
      score: 95,
      max_score: 100,
      status: "partial",
      judgments: [ok, violated],
    });
    expect(s).toEqual({
      id: "s1",
      createdAt: "2026-12-03T00:00:00Z",
      score: 95,
      maxScore: 100,
      status: "partial",
      judgments: [ok, violated],
    });
  });

  test("形が崩れた判定は表示しない", () => {
    const s = toSubmissionSummary({
      id: "s1",
      created_at: "t",
      score: 0,
      max_score: 10,
      status: "graded",
      judgments: [ok, { ...ok, status: "weird" }, null, "x"],
    });
    expect(s.judgments).toEqual([ok]);
    expect(toSubmissionSummary({ id: "s", created_at: "t", score: 0, max_score: 0, status: "graded", judgments: null }).judgments).toEqual([]);
  });

  test("判定の label は、あれば残し、無ければキーを作らない", () => {
    const labelled = { ...ok, label: "l" };
    const s = toSubmissionSummary({ id: "s", created_at: "t", score: 0, max_score: 10, status: "graded", judgments: [labelled, ok] });
    expect(s.judgments[0]).toEqual(labelled);
    expect(s.judgments[1]).toEqual(ok);
    expect("label" in s.judgments[1]).toBe(false);
  });
});
