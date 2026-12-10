import { describe, expect, test } from "vitest";
import { REFLECTION_AI_MINUTE_COOLDOWN_MS, REFLECTION_AI_STALE_MS } from "@/config/limits";
import { isReflectionRefusal, retryBlockAfter } from "@/lib/submissions/retry-block";

const NOW = Date.parse("2026-12-10T03:00:00.000Z");

describe("retryBlockAfter（断られたあと、このページでボタンをどうするか）", () => {
  test.each([
    ["daily_cap", { until: null, waiting: false }],
    ["row_cap", { until: null, waiting: false }],
    ["too_old", { until: null, waiting: false }],
    ["not_latest", { until: null, waiting: false }],
    ["not_found", { until: null, waiting: false }],
    ["cooldown", { until: NOW + REFLECTION_AI_MINUTE_COOLDOWN_MS, waiting: false }],
    ["running", { until: NOW + REFLECTION_AI_STALE_MS, waiting: true }],
  ] as const)("%s", (reason, block) => {
    expect(retryBlockAfter(reason, NOW)).toEqual(block);
  });
});

describe("isReflectionRefusal", () => {
  test("知っている理由だけ true", () => {
    expect(isReflectionRefusal("cooldown")).toBe(true);
    expect(isReflectionRefusal("not_found")).toBe(true);
    expect(isReflectionRefusal("other")).toBe(false);
    expect(isReflectionRefusal(undefined)).toBe(false);
    expect(isReflectionRefusal(1)).toBe(false);
    expect(isReflectionRefusal("toString")).toBe(false);
  });
});
