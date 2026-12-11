import { describe, expect, test } from "vitest";
import type { AiTry, Judgment } from "@/lib/grading/grade";
import {
  appendTry,
  cancelReservation,
  countAiTriesToday,
  countedTries,
  isCountedTry,
  makeTry,
  resolveRunning,
  withAiCancel,
  withAiResult,
  withAiTry,
} from "@/lib/grading/ai-tries";

const t = (result: AiTry["result"], at = "2026-12-10T01:00:00.000Z", on = "2026-12-10"): AiTry => ({ at, on, result });
const staleRunning = t("running", "2026-12-10T00:00:00.000Z");
const running = t("running", "2026-12-10T00:05:00.000Z");
const run = t("running", "2026-12-10T00:10:00.000Z");
const okT = t("ok", "2026-12-10T00:11:00.000Z");
const timeoutT = t("timeout", "2026-12-10T00:12:00.000Z");
const noKey = t("no_key", "2026-12-10T00:13:00.000Z");
const dailyCap = t("daily_cap", "2026-12-10T00:14:00.000Z");
const minute = t("rate_limited_minute", "2026-12-10T00:15:00.000Z");

function refl(o: Partial<Judgment> = {}): Judgment {
  return { criterionId: "reflection", condition: "c", explain: "e", deduct: 2, status: "pending", ...o };
}
function prog(o: Partial<Judgment> = {}): Judgment {
  return { criterionId: "prog", condition: "p", explain: "e", deduct: 3, status: "ok", ...o };
}

describe("appendTry", () => {
  test("running は置きかえず、必ず 1 件足す（止まった予約の 1 回を消さない）", () => {
    const r = appendTry([staleRunning], running);
    expect(r).toHaveLength(2);
    expect(countedTries(r)).toBe(2);
    expect(appendTry([run], okT).map((x) => x.result)).toEqual(["running", "ok"]);
  });
  test("止まり続ける関数: 予約 → 古くなる → 予約 … を 3 回で countedTries は 3（row_cap に届く）", () => {
    let tries: AiTry[] = [];
    for (let i = 0; i < 3; i++) tries = appendTry(tries, running);
    expect(countedTries(tries)).toBe(3);
  });
  test("数えない結果は最後の 1 件だけ残す", () => {
    const r = appendTry(appendTry([okT, noKey], dailyCap), minute);
    expect(r.map((x) => x.result)).toEqual(["ok", "rate_limited_minute"]);
  });
  test("最後が数える結果なら、数えない結果は足す", () => {
    expect(appendTry([okT], noKey).map((x) => x.result)).toEqual(["ok", "no_key"]);
  });
  test("undefined から始められ、元の配列は変えない", () => {
    expect(appendTry(undefined, noKey)).toEqual([noKey]);
    const before = [okT, noKey];
    appendTry(before, minute);
    expect(before).toEqual([okT, noKey]);
  });
});

describe("resolveRunning", () => {
  test("最後の running だけを結果で置きかえる。前の古い running は残る", () => {
    expect(resolveRunning([run], okT).map((x) => x.result)).toEqual(["ok"]);
    expect(resolveRunning([staleRunning, run], timeoutT).map((x) => x.result)).toEqual(["running", "timeout"]);
    expect(countedTries(resolveRunning([staleRunning, run], timeoutT))).toBe(2);
  });
  test("最後が running でない → 足す（予約が別の書き込みで消えていた場合）", () => {
    expect(resolveRunning([okT], timeoutT).map((x) => x.result)).toEqual(["ok", "timeout"]);
    expect(resolveRunning(undefined, okT)).toEqual([okT]);
  });
});

describe("cancelReservation", () => {
  test("最後の running を消してから数えない結果を足す（数えた回数は予約の前にもどる）", () => {
    const r = cancelReservation([okT, run], dailyCap);
    expect(r.map((x) => x.result)).toEqual(["ok", "daily_cap"]);
    expect(countedTries(r)).toBe(1);
    expect(cancelReservation([run], dailyCap)).toEqual([dailyCap]);
  });
  test("前の古い running は残す（消すのは最後の 1 件だけ）", () => {
    expect(cancelReservation([staleRunning, run], dailyCap).map((x) => x.result)).toEqual(["running", "daily_cap"]);
  });
  test("予約の前が数えない結果なら、それを置きかえる（数えない結果は最後の 1 件だけ）", () => {
    expect(cancelReservation([okT, noKey, run], dailyCap).map((x) => x.result)).toEqual(["ok", "daily_cap"]);
  });
  test("最後が running でない → 足す（appendTry と同じ）。元の配列は変えない", () => {
    expect(cancelReservation([okT], dailyCap).map((x) => x.result)).toEqual(["ok", "daily_cap"]);
    expect(cancelReservation(undefined, dailyCap)).toEqual([dailyCap]);
    const before = [okT, run];
    cancelReservation(before, dailyCap);
    expect(before).toEqual([okT, run]);
  });
});

describe("withAiCancel", () => {
  test("対象の予約を数えない結果に置きかえ、aiRev +1。対象外は同じオブジェクトのまま", () => {
    const p = prog();
    const r = withAiCancel([p, refl({ aiRev: 2, aiTries: [okT, run] })], ["reflection"], dailyCap);
    expect(r[0]).toBe(p);
    expect(r[1]).toMatchObject({ aiRev: 3, aiTries: [okT, dailyCap] });
  });
});

describe("isCountedTry", () => {
  test("no_key・daily_cap・rate_limited_* は数えない、ほかは数える", () => {
    for (const r of ["no_key", "daily_cap", "rate_limited_minute", "rate_limited_day"] as const) {
      expect(isCountedTry(r)).toBe(false);
    }
    for (const r of ["running", "ok", "timeout", "error", "invalid", "guarded"] as const) {
      expect(isCountedTry(r)).toBe(true);
    }
  });
  test("知らない値は数えない", () => {
    expect(isCountedTry("bogus" as AiTry["result"])).toBe(false);
  });
});

describe("makeTry", () => {
  test("2026-12-10T15:30:00Z → on は 2026-12-11（日本時間）", () => {
    expect(makeTry(new Date("2026-12-10T15:30:00Z"), "running")).toEqual({
      at: "2026-12-10T15:30:00.000Z",
      on: "2026-12-11",
      result: "running",
    });
  });
});

describe("countedTries", () => {
  test("数える結果だけを数える。undefined は 0", () => {
    expect(countedTries(undefined)).toBe(0);
    expect(countedTries([okT, timeoutT, minute])).toBe(2);
  });
});

describe("withAiTry", () => {
  test("対象の aiRev が無ければ 1、あれば +1。対象外の要素は同じオブジェクトのまま", () => {
    const p = prog();
    const a = refl();
    const b = refl({ criterionId: "reflection2", aiRev: 3, aiTries: [okT] });
    const r = withAiTry([p, a, b], ["reflection", "reflection2"], run);
    expect(r[0]).toBe(p);
    expect(r[1]).toMatchObject({ aiRev: 1, aiTries: [run] });
    expect(r[2]).toMatchObject({ aiRev: 4, aiTries: [okT, run] });
    expect(a.aiRev).toBeUndefined();
  });
});

describe("withAiResult", () => {
  test("最後の running を置きかえ、aiRev +1", () => {
    const p = prog();
    const r = withAiResult([p, refl({ aiRev: 1, aiTries: [run] })], ["reflection"], okT);
    expect(r[0]).toBe(p);
    expect(r[1]).toMatchObject({ aiRev: 2, aiTries: [okT] });
  });
});

describe("countAiTriesToday", () => {
  const today = "2026-12-10";
  test("止まった running と次の running は 2 回として数える", () => {
    const rows = [{ user_id: "u1", judgments: [refl({ aiTries: [staleRunning, run] })] }];
    expect(countAiTriesToday(rows, "u1", today)).toEqual({ mine: 2, all: 2 });
  });
  test("on が今日で数える結果だけ、mine と all に分けて足す。壊れた judgments の行は 0", () => {
    const yesterday = t("ok", "2026-12-09T01:00:00.000Z", "2026-12-09");
    const rows = [
      { user_id: "u1", judgments: [prog(), refl({ aiTries: [yesterday, okT, minute] })] },
      { user_id: "u2", judgments: [refl({ aiTries: [timeoutT, noKey] })] },
      { user_id: "u2", judgments: [refl({ aiTries: [okT] })] },
      { user_id: "u3", judgments: "broken" },
      { user_id: "u3", judgments: null },
      { user_id: "u3", judgments: [null, 5, { aiTries: "x" }, { aiTries: [null, { on: today }, { on: today, result: 1 }] }] },
    ];
    expect(countAiTriesToday(rows, "u1", today)).toEqual({ mine: 1, all: 3 });
    expect(countAiTriesToday(rows, "u2", today)).toEqual({ mine: 2, all: 3 });
  });
  test("1 回の呼び出しで複数の ai 基準に入った同じ試行は 1 回として数える", () => {
    const rows = [{ user_id: "u1", judgments: [refl({ aiTries: [okT] }), refl({ criterionId: "r2", aiTries: [okT] })] }];
    expect(countAiTriesToday(rows, "u1", today)).toEqual({ mine: 1, all: 1 });
  });
});
