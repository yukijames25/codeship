import { describe, expect, it } from "vitest";
import { SAME_TURN_MS, gapStats, parseCalledAt } from "../../../scripts/sim/same-turn";

describe("parseCalledAt", () => {
  it("13桁の数字だけを ms として読む", () => {
    expect(parseCalledAt("1764817200040")).toBe(1764817200040);
  });
  it("無い・空・数字でない・date が %3N を知らないときは null", () => {
    expect(parseCalledAt(undefined)).toBeNull();
    expect(parseCalledAt("")).toBeNull();
    expect(parseCalledAt("abc")).toBeNull();
    expect(parseCalledAt("%3N")).toBeNull();
    expect(parseCalledAt("1764817200")).toBeNull();
  });
});

describe("gapStats", () => {
  it("しきい値より短い数と、しきい値以上の最小を出す。gapMs の無い命令は数えない", () => {
    expect(SAME_TURN_MS).toBe(250);
    expect(gapStats([{ gapMs: 40 }, {}, { gapMs: 1300 }, { gapMs: 2000 }])).toEqual({ below: 1, minAbove: 1300 });
  });
  it("しきい値ちょうどは、以上の側", () => {
    expect(gapStats([{ gapMs: 249 }, { gapMs: 250 }])).toEqual({ below: 1, minAbove: 250 });
  });
  it("空なら 0 と null", () => {
    expect(gapStats([])).toEqual({ below: 0, minAbove: null });
  });
});
