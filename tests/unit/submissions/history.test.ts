import { describe, expect, test } from "vitest";
import { applyMentorJudgment, toJudgment, toSubmissionSummary } from "@/lib/submissions/history";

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

describe("toJudgment", () => {
  test("by と mentorNote を通す", () => {
    const j = { ...ok, by: "mentor", mentorNote: "よく書けています" };
    expect(toJudgment(j)).toEqual(j);
  });
  test("by が mentor 以外・mentorNote が文字列以外なら捨てる", () => {
    expect(toJudgment({ ...ok, by: "ai", mentorNote: 1 })).toEqual(ok);
  });
  test("形が崩れていれば null", () => {
    expect(toJudgment({ ...ok, deduct: "5" })).toBeNull();
  });
});

describe("applyMentorJudgment", () => {
  const pending = { ...ok, criterionId: "r", deduct: 3, status: "pending" };

  test("保留を ok にすると graded になり、点数は変わらない", () => {
    expect(applyMentorJudgment([violated, pending], 10, { criterionId: "r", status: "ok", note: "いいですね" })).toEqual({
      judgments: [violated, { ...pending, status: "ok", by: "mentor", mentorNote: "いいですね" }],
      score: 5,
      status: "graded",
    });
  });
  test("保留を violated にすると、保存された deduct を引く。ひとことが空ならキーを作らない", () => {
    const r = applyMentorJudgment([ok, pending], 10, { criterionId: "r", status: "violated", note: "" });
    expect(r).toEqual({ judgments: [ok, { ...pending, status: "violated", by: "mentor" }], score: 7, status: "graded" });
  });
  test("ほかに保留が残れば partial のまま", () => {
    const other = { ...pending, criterionId: "r2" };
    expect(applyMentorJudgment([pending, other], 10, { criterionId: "r", status: "ok", note: "" })?.status).toBe("partial");
  });
  test("判定し直すと、前のひとことは残らない。ほかの要素は触らない", () => {
    const judged = { ...pending, status: "ok", by: "mentor", mentorNote: "前" };
    const r = applyMentorJudgment([judged, "x"], 10, { criterionId: "r", status: "violated", note: "" });
    expect(r?.judgments).toEqual([{ ...pending, status: "violated", by: "mentor" }, "x"]);
  });
  test("基準が無い・配列でないなら null", () => {
    expect(applyMentorJudgment([ok], 10, { criterionId: "zzz", status: "ok", note: "" })).toBeNull();
    expect(applyMentorJudgment(null, 10, { criterionId: "a", status: "ok", note: "" })).toBeNull();
  });
});
