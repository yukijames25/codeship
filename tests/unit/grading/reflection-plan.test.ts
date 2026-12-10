import { describe, expect, test } from "vitest";
import type { Judgment } from "@/lib/grading/grade";
import {
  EMPTY_REFLECTION_NOTE,
  decideReflectionAtSubmit,
  ruleForEmptyReflection,
  type PreviousSubmission,
} from "@/lib/grading/reflection-plan";

const NOW = new Date("2026-12-10T03:00:00.000Z");

function refl(o: Partial<Judgment> = {}): Judgment {
  return { criterionId: "reflection", condition: "c", explain: "e", deduct: 2, status: "pending", ...o };
}
function prog(o: Partial<Judgment> = {}): Judgment {
  return { criterionId: "prog", condition: "p", explain: "e", deduct: 3, status: "violated", ...o };
}

const prevAi = refl({
  status: "violated",
  by: "ai",
  note: "理由が書かれていません",
  aiMistakeId: "m-1",
  aiUnknown: true,
  aiModel: "test-model",
  aiNoteReplaced: true,
  aiRev: 2,
  aiTries: [{ at: "2026-12-10T01:00:00.000Z", on: "2026-12-10", result: "ok" }],
});

function previous(o: Partial<PreviousSubmission> = {}): PreviousSubmission {
  return {
    id: "prev-1",
    contentVersion: "v1",
    reflection: "if 文で条件を判定しています",
    judgments: [prog({ status: "ok" }), prevAi],
    ...o,
  };
}

type Input = Parameters<typeof decideReflectionAtSubmit>[0];
function input(o: Partial<Input> = {}): Input {
  return {
    judgments: [prog(), refl()],
    aiCriterionIds: ["reflection"],
    reflection: "if 文で条件を判定しています",
    contentVersion: "v1",
    previous: null,
    canGrade: true,
    hasKey: true,
    counts: { mine: 0, all: 0 },
    now: NOW,
    ...o,
  };
}
const reflOf = (js: Judgment[]) => js.find((j) => j.criterionId === "reflection")!;

describe("decideReflectionAtSubmit", () => {
  test("ai 基準が無い → leave（judgments はそのまま）", () => {
    const judgments = [prog()];
    const d = decideReflectionAtSubmit(input({ judgments, aiCriterionIds: [] }));
    expect(d.kind).toBe("leave");
    expect(d.judgments).toBe(judgments);
  });

  test("空白だけの考察 → rule の ✗（全角空白だけも空とみなす）", () => {
    for (const reflection of ["", "  \n\t", "　　"]) {
      const d = decideReflectionAtSubmit(input({ reflection }));
      expect(d.kind).toBe("rule");
      expect(reflOf(d.judgments)).toMatchObject({ status: "violated", by: "rule", note: EMPTY_REFLECTION_NOTE });
      expect(reflOf(d.judgments).aiTries).toBeUndefined();
      expect(d.judgments[0]).toEqual(prog());
    }
  });

  test("考察が同じでコードは違う → copied、aiCopiedFrom は前の id", () => {
    const d = decideReflectionAtSubmit(input({ previous: previous() }));
    expect(d.kind).toBe("copied");
    const r = reflOf(d.judgments);
    expect(r).toMatchObject({
      status: "violated",
      by: "ai",
      note: "理由が書かれていません",
      aiMistakeId: "m-1",
      aiUnknown: true,
      aiModel: "test-model",
      aiNoteReplaced: true,
      aiCopiedFrom: "prev-1",
      aiTries: [],
    });
    expect(r.aiRev).toBeUndefined();
    // プログラムの判定は今回の結果のまま
    expect(d.judgments[0]).toEqual(prog());
  });

  test("copied は前の判定に無いフィールドを足さない（✓ のとき）", () => {
    const prevOk = refl({ status: "ok", by: "ai", note: "よく書けています", aiModel: "test-model" });
    const d = decideReflectionAtSubmit(input({ previous: previous({ judgments: [prevOk] }) }));
    expect(d.kind).toBe("copied");
    const r = reflOf(d.judgments);
    expect(r.status).toBe("ok");
    expect(r.aiMistakeId).toBeUndefined();
    expect(r.aiUnknown).toBeUndefined();
    expect(r.aiNoteReplaced).toBeUndefined();
  });

  test("考察が前と同じ → counts が undefined でも copied（数を読まずに決まる）", () => {
    const d = decideReflectionAtSubmit(input({ previous: previous(), counts: undefined }));
    expect(d.kind).toBe("copied");
  });

  test("考察が 1 文字でも違う → 写さない（reserve）", () => {
    const d = decideReflectionAtSubmit(input({ previous: previous({ reflection: "if 文で条件を判定しています。" }) }));
    expect(d.kind).toBe("reserve");
  });

  test("前の判定が by: mentor → 写さない（reserve）", () => {
    const prevMentor = refl({ status: "ok", by: "mentor", note: "よい" });
    const d = decideReflectionAtSubmit(input({ previous: previous({ judgments: [prevMentor] }) }));
    expect(d.kind).toBe("reserve");
  });

  test("前の判定が pending・by: rule → 写さない", () => {
    for (const j of [refl({ aiTries: [] }), refl({ status: "violated", by: "rule", note: EMPTY_REFLECTION_NOTE })]) {
      const d = decideReflectionAtSubmit(input({ previous: previous({ judgments: [j] }) }));
      expect(d.kind).toBe("reserve");
    }
  });

  test("content_version が違う → 写さない", () => {
    const d = decideReflectionAtSubmit(input({ previous: previous({ contentVersion: "v0" }) }));
    expect(d.kind).toBe("reserve");
  });

  test("前の judgments が壊れていても落ちない（写さない）", () => {
    for (const judgments of [null, "x", [null, 1, { criterionId: "reflection", by: "ai", status: "maybe" }]]) {
      const d = decideReflectionAtSubmit(input({ previous: previous({ judgments }) }));
      expect(d.kind).toBe("reserve");
    }
  });

  test("canGrade が false → leave（今と同じ pending）", () => {
    const base = input({ canGrade: false });
    const d = decideReflectionAtSubmit(base);
    expect(d.kind).toBe("leave");
    expect(d.judgments).toBe(base.judgments);
    expect(reflOf(d.judgments).status).toBe("pending");
  });

  test("キー無し → no_key の試行 1 件、aiRev は 1", () => {
    const d = decideReflectionAtSubmit(input({ hasKey: false, counts: undefined }));
    expect(d.kind).toBe("no_key");
    const r = reflOf(d.judgments);
    expect(r.status).toBe("pending");
    expect(r.aiTries).toEqual([{ at: NOW.toISOString(), on: "2026-12-10", result: "no_key" }]);
    expect(r.aiRev).toBe(1);
    expect(d.judgments[0]).toEqual(prog());
  });

  test("mine 8 → daily_cap、all 20 → daily_cap、mine 7・all 19 → reserve", () => {
    const capped = decideReflectionAtSubmit(input({ counts: { mine: 8, all: 8 } }));
    expect(capped.kind).toBe("daily_cap");
    expect(reflOf(capped.judgments).aiTries).toEqual([{ at: NOW.toISOString(), on: "2026-12-10", result: "daily_cap" }]);
    expect(reflOf(capped.judgments).aiRev).toBe(1);
    expect(decideReflectionAtSubmit(input({ counts: { mine: 0, all: 20 } })).kind).toBe("daily_cap");
    expect(decideReflectionAtSubmit(input({ counts: { mine: 7, all: 19 } })).kind).toBe("reserve");
  });

  test("hasKey true で counts が undefined → needs_counts、null → leave（AI を呼ばず pending）", () => {
    const base = input({ counts: undefined });
    const n = decideReflectionAtSubmit(base);
    expect(n.kind).toBe("needs_counts");
    expect(n.judgments).toBe(base.judgments);
    const nullBase = input({ counts: null });
    const l = decideReflectionAtSubmit(nullBase);
    expect(l.kind).toBe("leave");
    expect(l.judgments).toBe(nullBase.judgments);
  });

  test("reserve → 最後の試行が running、aiRev: 1", () => {
    const d = decideReflectionAtSubmit(input());
    expect(d.kind).toBe("reserve");
    const r = reflOf(d.judgments);
    expect(r.status).toBe("pending");
    expect(r.aiTries?.at(-1)).toEqual({ at: NOW.toISOString(), on: "2026-12-10", result: "running" });
    expect(r.aiRev).toBe(1);
    expect(d.judgments[0]).toEqual(prog());
  });

  test("ai 基準が 2 つ: 片方しか写せない → 写さずに reserve（両方に予約）", () => {
    const judgments = [refl(), refl({ criterionId: "reflection2" })];
    const d = decideReflectionAtSubmit(
      input({ judgments, aiCriterionIds: ["reflection", "reflection2"], previous: previous() }),
    );
    expect(d.kind).toBe("reserve");
    expect(d.judgments.every((j) => j.aiTries?.at(-1)?.result === "running")).toBe(true);
  });
});

describe("ruleForEmptyReflection", () => {
  test("空白だけ → ai 基準だけ rule の ✗。空でなければ同じ配列", () => {
    const judgments = [prog(), refl()];
    const r = ruleForEmptyReflection(judgments, ["reflection"], " 　\n");
    expect(r[0]).toEqual(prog());
    expect(r[1]).toEqual({ ...refl(), status: "violated", by: "rule", note: EMPTY_REFLECTION_NOTE });
    expect(judgments[1].status).toBe("pending"); // 元の配列は変えない
    expect(ruleForEmptyReflection(judgments, ["reflection"], "書きました")).toBe(judgments);
  });

  test("メンターが判定済みの要素には触らない", () => {
    const judgments = [refl({ status: "ok", by: "mentor" })];
    expect(ruleForEmptyReflection(judgments, ["reflection"], "")[0]).toEqual(judgments[0]);
  });
});
