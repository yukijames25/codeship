import { describe, expect, test } from "vitest";
import { applyMentorJudgment, toAiTry, toJudgment, toSubmissionSummary } from "@/lib/submissions/history";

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
  test("知らない by・mentorNote が文字列以外なら捨てる", () => {
    expect(toJudgment({ ...ok, by: "robot", mentorNote: 1 })).toEqual(ok);
  });
  test("形が崩れていれば null", () => {
    expect(toJudgment({ ...ok, deduct: "5" })).toBeNull();
  });

  const tried = { at: "2026-12-10T00:00:00Z", on: "2026-12-10", result: "ok" };

  test("toJudgment は by の ai・rule と ai のフィールドを読む", () => {
    const full = {
      ...ok,
      note: "保存庫の解説",
      by: "ai",
      aiNote: "前のひとこと",
      aiVerdict: "violated",
      aiMistakeId: "m-1",
      aiUnknown: true,
      aiNoteReplaced: true,
      aiCopiedFrom: "s0",
      aiModel: "test-model",
      aiRev: 2,
      aiTries: [tried, { at: "2026-12-10T00:01:00Z", on: "2026-12-10", result: "running" }],
    };
    expect(toJudgment(full)).toEqual(full);
    expect(toJudgment({ ...ok, by: "rule" })).toEqual({ ...ok, by: "rule" });
  });

  test("toJudgment は形の違う ai のフィールドを捨てる（aiRev が文字列、aiUnknown が false など）", () => {
    const j = toJudgment({
      ...ok,
      aiNote: 1,
      aiVerdict: "pending",
      aiMistakeId: null,
      aiUnknown: false,
      aiNoteReplaced: "true",
      aiCopiedFrom: 3,
      aiModel: {},
      aiRev: "3",
      aiTries: "x",
    });
    expect(j).toEqual(ok);
    expect(toJudgment({ ...ok, aiRev: 1.5 })).toEqual(ok);
    expect(toJudgment({ ...ok, aiRev: -1 })).toEqual(ok);
    expect(toJudgment({ ...ok, aiRev: 0 })).toEqual({ ...ok, aiRev: 0 });
  });

  test("toJudgment は aiTries の壊れた要素だけ捨てる", () => {
    const j = toJudgment({ ...ok, aiTries: [tried, { at: 1 }, { at: "x", on: "y", result: "nope" }, null] });
    expect(j?.aiTries).toEqual([tried]);
  });

  test("toAiTry は知っている result だけ通し、未知のフィールドは捨てる", () => {
    expect(toAiTry({ ...tried, result: "rate_limited_minute", extra: 1 })).toEqual({ ...tried, result: "rate_limited_minute" });
    expect(toAiTry({ ...tried, result: "guarded" })).toEqual({ ...tried, result: "guarded" });
    expect(toAiTry({ ...tried, result: "nope" })).toBeNull();
    expect(toAiTry({ ...tried, at: "x" })).toBeNull();
    expect(toAiTry({ ...tried, on: "12/10" })).toBeNull();
    expect(toAiTry("x")).toBeNull();
  });
});

describe("applyMentorJudgment", () => {
  const pending = { ...ok, criterionId: "r", deduct: 3, status: "pending" };

  test("judgedAt を渡すと、その1件だけに mentorJudgedAt を残し、ほかの要素は変えない", () => {
    const at = "2026-12-10T09:00:00.000Z";
    const r = applyMentorJudgment([violated, pending], 10, { criterionId: "r", status: "ok", note: "", judgedAt: at })!;
    expect(r.judgments).toEqual([violated, { ...pending, status: "ok", by: "mentor", mentorJudgedAt: at }]);
  });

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
  const aiViolated = {
    ...ok,
    criterionId: "reflection",
    deduct: 3,
    status: "violated",
    by: "ai",
    note: "保存庫の解説",
    aiMistakeId: "m-1",
    aiModel: "test-model",
    aiRev: 2,
    aiTries: [{ at: "2026-12-10T00:00:00Z", on: "2026-12-10", result: "ok" }],
  };

  test("applyMentorJudgment: AI と同じ判定なら note を残し by: mentor、aiVerdict に前の status", () => {
    const r = applyMentorJudgment([aiViolated], 10, { criterionId: "reflection", status: "violated", note: "" });
    expect(r?.judgments[0]).toMatchObject({ by: "mentor", note: "保存庫の解説", aiVerdict: "violated" });
    expect(r?.judgments[0]).not.toHaveProperty("aiNote");
    expect(r).toMatchObject({ score: 7, status: "graded" });
  });
  test("applyMentorJudgment: AI と違う判定なら note を aiNote に移して消す", () => {
    const r = applyMentorJudgment([aiViolated], 10, { criterionId: "reflection", status: "ok", note: "よく書けています" });
    const j = r?.judgments[0];
    expect(j).toMatchObject({ status: "ok", by: "mentor", aiNote: "保存庫の解説", aiVerdict: "violated", mentorNote: "よく書けています" });
    expect(j).not.toHaveProperty("note");
    expect(r).toMatchObject({ score: 10, status: "graded" });
  });
  test("applyMentorJudgment: 確認のあとで訂正し直すと、AI のひとことは aiNote に移り、aiVerdict は AI のまま", () => {
    const confirmed = applyMentorJudgment([aiViolated], 10, { criterionId: "reflection", status: "violated", note: "" })!;
    const corrected = applyMentorJudgment(confirmed.judgments, 10, { criterionId: "reflection", status: "ok", note: "" })!;
    expect(corrected.judgments[0]).toMatchObject({ status: "ok", by: "mentor", aiNote: "保存庫の解説", aiVerdict: "violated" });
    expect(corrected.judgments[0]).not.toHaveProperty("note");
    const back = applyMentorJudgment(corrected.judgments, 10, { criterionId: "reflection", status: "violated", note: "" })!;
    expect(back.judgments[0]).toMatchObject({ status: "violated", note: "保存庫の解説", aiVerdict: "violated" });
    expect(back.judgments[0]).not.toHaveProperty("aiNote");
  });
  test("applyMentorJudgment: by: rule を直すと note を消す（aiVerdict は入れない）", () => {
    const rule = { ...ok, criterionId: "reflection", deduct: 3, status: "violated", by: "rule", note: "考察が書かれていません" };
    const r = applyMentorJudgment([rule], 10, { criterionId: "reflection", status: "ok", note: "" });
    const j = r?.judgments[0];
    expect(j).toMatchObject({ status: "ok", by: "mentor" });
    expect(j).not.toHaveProperty("note");
    expect(j).not.toHaveProperty("aiVerdict");
    expect(j).not.toHaveProperty("aiNote");
  });
  test("applyMentorJudgment: aiTries・aiRev はそのまま残る", () => {
    const r = applyMentorJudgment([aiViolated], 10, { criterionId: "reflection", status: "ok", note: "" });
    expect(r?.judgments[0]).toMatchObject({
      aiTries: aiViolated.aiTries,
      aiRev: 2,
      aiMistakeId: "m-1",
      aiModel: "test-model",
    });
  });
  test("applyMentorJudgment: AI が判定していない保留の判定には aiVerdict を入れない", () => {
    const r = applyMentorJudgment([pending], 10, { criterionId: "r", status: "ok", note: "" });
    expect(r?.judgments[0]).not.toHaveProperty("aiVerdict");
  });

  test("applyMentorJudgment: AI ✗ → メンター ✓ → メンター ✗ と書きかえるたびに、ひとことの置き場と点・状態が計算し直される", () => {
    const other = { ...pending, criterionId: "r2" };
    const first = applyMentorJudgment([aiViolated, other], 10, { criterionId: "reflection", status: "ok", note: "よく書けています" })!;
    expect(first.judgments[0]).toMatchObject({ status: "ok", by: "mentor", aiNote: "保存庫の解説", aiVerdict: "violated", mentorNote: "よく書けています" });
    expect(first.judgments[0]).not.toHaveProperty("note");
    expect(first).toMatchObject({ score: 10, status: "partial" });

    const second = applyMentorJudgment(first.judgments, 10, { criterionId: "reflection", status: "violated", note: "" })!;
    expect(second.judgments[0]).toMatchObject({ status: "violated", by: "mentor", note: "保存庫の解説", aiVerdict: "violated" });
    expect(second.judgments[0]).not.toHaveProperty("aiNote");
    expect(second.judgments[0]).not.toHaveProperty("mentorNote");
    expect(second).toMatchObject({ score: 7, status: "partial" });

    const third = applyMentorJudgment(second.judgments, 10, { criterionId: "r2", status: "violated", note: "" })!;
    expect(third).toMatchObject({ score: 4, status: "graded" });
    const fourth = applyMentorJudgment(third.judgments, 10, { criterionId: "reflection", status: "ok", note: "直しました" })!;
    expect(fourth.judgments[0]).toMatchObject({ status: "ok", aiNote: "保存庫の解説", aiVerdict: "violated", mentorNote: "直しました" });
    expect(fourth).toMatchObject({ score: 7, status: "graded" });
  });
  test("applyMentorJudgment: rule → メンター → メンターと書きかえても aiVerdict・note は付かない", () => {
    const rule = { ...ok, criterionId: "reflection", deduct: 3, status: "violated", by: "rule", note: "考察が書かれていません" };
    const once = applyMentorJudgment([rule], 10, { criterionId: "reflection", status: "ok", note: "見ました" })!;
    const twice = applyMentorJudgment(once.judgments, 10, { criterionId: "reflection", status: "violated", note: "" })!;
    const j = twice.judgments[0];
    expect(j).toMatchObject({ status: "violated", by: "mentor" });
    expect(j).not.toHaveProperty("aiVerdict");
    expect(j).not.toHaveProperty("aiNote");
    expect(j).not.toHaveProperty("note");
    expect(j).not.toHaveProperty("mentorNote");
    expect(twice).toMatchObject({ score: 7, status: "graded" });
  });

  test("基準が無い・配列でないなら null", () => {
    expect(applyMentorJudgment([ok], 10, { criterionId: "zzz", status: "ok", note: "" })).toBeNull();
    expect(applyMentorJudgment(null, 10, { criterionId: "a", status: "ok", note: "" })).toBeNull();
  });
});
