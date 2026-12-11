import { describe, expect, test } from "vitest";
import type { Assignment } from "@/lib/content/schema";
import { submittedIdsOf, summarizeProgress, type SubmissionSummaryRow } from "@/lib/progress";

function a(id: string, day: number, order: number, points = 10): Assignment {
  return {
    id,
    title: id,
    day,
    order,
    points,
    statement: "",
    writeIn: "html",
    lesson: "day1-html",
    reflectionPrompt: "",
    starter: { html: "", css: "", js: "" },
    criteria: [],
    track: "core",
    contentVersion: "v",
  };
}
const row = (
  assignment_id: string,
  score: number,
  status: "graded" | "partial",
  created_at: string,
): SubmissionSummaryRow => ({ assignment_id, score, max_score: 10, status, created_at });

const list = [a("b", 1, 2), a("a", 1, 1), a("c", 2, 1)];

describe("summarizeProgress", () => {
  test("最高点・回数・次の未提出課題を集計する", () => {
    const r = summarizeProgress(list, [
      row("a", 4, "graded", "2026-12-01T00:00:00Z"),
      row("a", 8, "graded", "2026-12-02T00:00:00Z"),
      row("a", 6, "partial", "2026-12-03T00:00:00Z"),
    ]);
    expect(r.byId.a).toEqual({
      assignmentId: "a",
      bestScore: 8,
      maxScore: 10,
      latestStatus: "partial",
      attempts: 3,
    });
    expect(r.byId.b.bestScore).toBeNull();
    expect(r.byId.b.attempts).toBe(0);
    expect(r.submittedCount).toBe(1);
    expect(r.nextAssignmentId).toBe("b");
  });
  test("提出が0件なら並び順で最初の課題が次", () => {
    const r = summarizeProgress(list, []);
    expect(r.nextAssignmentId).toBe("a");
    expect(r.submittedCount).toBe(0);
    expect(r.byId.a.maxScore).toBe(10);
  });
  test("全部提出済みなら null", () => {
    const rows = ["a", "b", "c"].map((id) => row(id, 10, "graded", "2026-12-01T00:00:00Z"));
    expect(summarizeProgress(list, rows).nextAssignmentId).toBeNull();
  });
  test("課題一覧にない課題の提出は無視する", () => {
    const r = summarizeProgress(list, [row("zzz", 1, "graded", "2026-12-01T00:00:00Z")]);
    expect(r.submittedCount).toBe(0);
  });
});

describe("submittedIdsOf", () => {
  test("1回以上提出した課題の id だけを集める", () => {
    const r = summarizeProgress(list, [row("c", 5, "graded", "2026-12-01T00:00:00Z")]);
    expect([...submittedIdsOf(r.byId)]).toEqual(["c"]);
    expect(submittedIdsOf(summarizeProgress(list, []).byId).size).toBe(0);
  });
});
