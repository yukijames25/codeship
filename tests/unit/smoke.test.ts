import { describe, expect, it } from "vitest";
import { LOOP_MAX_ITERATIONS } from "@/config/limits";

describe("smoke", () => {
  it("ループ上限が定義されている", () => {
    expect(LOOP_MAX_ITERATIONS).toBe(100_000);
  });
});
