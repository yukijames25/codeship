import { describe, expect, test } from "vitest";
import type { AiTry, Judgment } from "@/lib/grading/grade";
import { findReflectionJudgment, reflectionAiState } from "@/lib/grading/reflection-state";

const NOW = new Date("2026-12-10T03:00:00.000Z"); // 日本時間 12/10 12:00
const CREATED = "2026-12-10T02:00:00.000Z";
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

function refl(o: Partial<Judgment> = {}): Judgment {
  return { criterionId: "reflection", condition: "c", explain: "e", deduct: 2, status: "pending", ...o };
}
const tr = (result: AiTry["result"], at: string, on = "2026-12-10"): AiTry => ({ at, on, result });
const withTries = (...aiTries: AiTry[]) => refl({ aiTries, aiRev: aiTries.length });

describe("findReflectionJudgment", () => {
  test("pending・by ai/rule・ai のフィールドのある最初の要素", () => {
    const prog: Judgment = { criterionId: "p", condition: "p", explain: "e", deduct: 1, status: "ok" };
    expect(findReflectionJudgment([prog])).toBeUndefined();
    expect(findReflectionJudgment([prog, refl()])?.criterionId).toBe("reflection");
    expect(findReflectionJudgment([prog, refl({ status: "ok", by: "ai" })])?.by).toBe("ai");
    expect(findReflectionJudgment([prog, refl({ status: "violated", by: "rule" })])?.by).toBe("rule");
    expect(findReflectionJudgment([prog, refl({ status: "ok", by: "mentor", aiRev: 2 })])?.by).toBe("mentor");
    expect(findReflectionJudgment([prog, refl({ status: "ok", by: "mentor", aiTries: [] })])?.by).toBe("mentor");
    expect(findReflectionJudgment([prog, refl({ status: "ok", by: "mentor" })])).toBeUndefined();
  });
});

describe("reflectionAiState", () => {
  test("判定が無い → none", () => {
    expect(reflectionAiState(undefined, NOW, CREATED)).toEqual({ kind: "none", canRetry: false });
  });

  test("by のある判定 → judged_*（ボタンなし）", () => {
    expect(reflectionAiState(refl({ status: "ok", by: "ai" }), NOW, CREATED)).toEqual({ kind: "judged_ai", canRetry: false });
    expect(reflectionAiState(refl({ status: "violated", by: "rule" }), NOW, CREATED).kind).toBe("judged_rule");
    // メンターが pending のまま判定した古い形でも by が先
    expect(reflectionAiState(refl({ by: "mentor", aiTries: [tr("ok", ago(1000))] }), NOW, CREATED).kind).toBe(
      "judged_mentor",
    );
  });

  test("pending でなく by も無い → none", () => {
    expect(reflectionAiState(refl({ status: "ok" }), NOW, CREATED).kind).toBe("none");
  });

  test("70 秒以内の running → running / 71 秒 → retry で canRetry", () => {
    const r = reflectionAiState(withTries(tr("running", ago(70_000))), NOW, CREATED);
    expect(r.kind).toBe("running");
    expect(r.canRetry).toBe(false);
    expect(r.retryAt).toBe(NOW.toISOString()); // 古くなる時刻（at + 70 秒）。画面はこの時刻に描き直す
    expect(reflectionAiState(withTries(tr("running", ago(71_000))), NOW, CREATED)).toEqual({
      kind: "retry",
      canRetry: true,
    });
  });

  test("rate_limited_minute から 59 秒 → minute で canRetry false、61 秒 → true", () => {
    const at = ago(59_000);
    const r = reflectionAiState(withTries(tr("rate_limited_minute", at)), NOW, CREATED);
    expect(r).toEqual({ kind: "minute", canRetry: false, retryAt: new Date(Date.parse(at) + 60_000).toISOString() });
    const r2 = reflectionAiState(withTries(tr("rate_limited_minute", ago(61_000))), NOW, CREATED);
    expect(r2.kind).toBe("minute");
    expect(r2.canRetry).toBe(true);
  });

  test("今日の daily_cap → day / 前日の daily_cap → retry", () => {
    expect(reflectionAiState(withTries(tr("daily_cap", ago(1000))), NOW, CREATED)).toEqual({
      kind: "day",
      canRetry: false,
    });
    expect(reflectionAiState(withTries(tr("rate_limited_day", ago(1000))), NOW, CREATED).kind).toBe("day");
    const yesterday = tr("daily_cap", "2026-12-09T14:00:00.000Z", "2026-12-09");
    expect(reflectionAiState(withTries(yesterday), NOW, "2026-12-09T13:00:00.000Z")).toEqual({
      kind: "retry",
      canRetry: true,
    });
  });

  test("数えた試行 3 回 → mentor、8 日前の提出 → mentor、no_key → mentor、guarded → mentor", () => {
    const three = withTries(tr("timeout", ago(300_000)), tr("error", ago(200_000)), tr("invalid", ago(100_000)));
    expect(reflectionAiState(three, NOW, CREATED)).toEqual({ kind: "mentor", canRetry: false });
    // 3 回目が古い running でも mentor
    const stale3 = withTries(tr("running", ago(900_000)), tr("running", ago(800_000)), tr("running", ago(700_000)));
    expect(reflectionAiState(stale3, NOW, CREATED).kind).toBe("mentor");
    // 3 回目が採点中なら running が先
    const live3 = withTries(tr("timeout", ago(300_000)), tr("error", ago(200_000)), tr("running", ago(1000)));
    expect(reflectionAiState(live3, NOW, CREATED).kind).toBe("running");
    expect(reflectionAiState(withTries(tr("timeout", ago(1000))), NOW, ago(8 * 86_400_000)).kind).toBe("mentor");
    expect(reflectionAiState(withTries(tr("no_key", ago(1000))), NOW, CREATED).kind).toBe("mentor");
    expect(reflectionAiState(withTries(tr("guarded", ago(1000))), NOW, CREATED).kind).toBe("mentor");
    // 8 日前の試行なしの古い行も mentor（押しても too_old になる）
    expect(reflectionAiState(refl(), NOW, ago(8 * 86_400_000)).kind).toBe("mentor");
  });

  test("数えた試行 2 回と、そのあとの rate_limited_minute → minute", () => {
    const j = withTries(tr("timeout", ago(300_000)), tr("error", ago(200_000)), tr("rate_limited_minute", ago(1000)));
    expect(reflectionAiState(j, NOW, CREATED).kind).toBe("minute");
  });

  test("timeout・error・invalid → retry", () => {
    for (const r of ["timeout", "error", "invalid"] as const) {
      expect(reflectionAiState(withTries(tr(r, ago(1000))), NOW, CREATED)).toEqual({ kind: "retry", canRetry: true });
    }
  });

  test("試行の無い古い行の pending → retry", () => {
    expect(reflectionAiState(refl(), NOW, ago(3 * 86_400_000))).toEqual({ kind: "retry", canRetry: true });
    expect(reflectionAiState(refl({ aiTries: [] }), NOW, CREATED)).toEqual({ kind: "retry", canRetry: true });
  });
});
