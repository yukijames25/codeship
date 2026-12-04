import { describe, expect, it } from "vitest";
import type { Assignment } from "@/lib/content/schema";
import { isUuid, summarizeLearner } from "@/lib/mentor";
import type { SubmissionSummaryRow } from "@/lib/progress";

const assignments = [
  { id: "a1", day: 1, order: 1, points: 10 },
  { id: "a2", day: 1, order: 2, points: 10 },
  { id: "a3", day: 2, order: 1, points: 10 },
] as unknown as Assignment[];

function row(assignment_id: string, created_at: string, status: "graded" | "partial", score = 5): SubmissionSummaryRow {
  return { assignment_id, score, max_score: 10, status, created_at };
}

describe("summarizeLearner", () => {
  it("提出0なら submitted 0・lastSubmittedAt null", () => {
    expect(summarizeLearner(assignments, [], 0)).toEqual({
      submitted: 0,
      total: 3,
      lastSubmittedAt: null,
      pendingCount: 0,
      stumbleCount: 0,
    });
  });

  it("同じ課題に2回出しても submitted は1、lastSubmittedAt は新しい方", () => {
    const r = summarizeLearner(
      assignments,
      [row("a1", "2026-12-01T00:00:00Z", "graded"), row("a1", "2026-12-03T00:00:00Z", "graded")],
      2,
    );
    expect(r.submitted).toBe(1);
    expect(r.lastSubmittedAt).toBe("2026-12-03T00:00:00Z");
    expect(r.stumbleCount).toBe(2);
  });

  it("最新が partial の課題だけ pendingCount に数える", () => {
    const r = summarizeLearner(
      assignments,
      [
        row("a1", "2026-12-01T00:00:00Z", "partial"),
        row("a1", "2026-12-02T00:00:00Z", "graded"),
        row("a2", "2026-12-01T00:00:00Z", "graded"),
        row("a2", "2026-12-02T00:00:00Z", "partial"),
      ],
      0,
    );
    expect(r.pendingCount).toBe(1);
    expect(r.submitted).toBe(2);
  });

  it("課題に無い assignment_id は数えない", () => {
    const r = summarizeLearner(assignments, [row("zzz", "2026-12-01T00:00:00Z", "partial")], 0);
    expect(r.submitted).toBe(0);
    expect(r.pendingCount).toBe(0);
  });
});

describe("isUuid", () => {
  it("正しい uuid は true", () => {
    expect(isUuid("123e4567-e89b-12d3-a456-426614174000")).toBe(true);
  });
  it("ちがう形は false", () => {
    expect(isUuid("abc")).toBe(false);
    expect(isUuid("../x")).toBe(false);
    expect(isUuid("")).toBe(false);
  });
});
