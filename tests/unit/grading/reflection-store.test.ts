import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { SupabaseClient } from "@supabase/supabase-js";
import { casFilters, countReflectionAiToday } from "@/lib/grading/reflection-store";

describe("casFilters", () => {
  test("casFilters は短い条件だけで、judgments 全体を含まない", () => {
    expect(casFilters([{ index: 2, criterionId: "reflection", prevRev: 3 }])).toEqual([
      { column: "status", op: "eq", value: "partial" },
      { column: "judgments->2->>criterionId", op: "eq", value: "reflection" },
      { column: "judgments->2->>status", op: "eq", value: "pending" },
      { column: "judgments->2->>aiRev", op: "eq", value: "3" },
    ]);
  });

  test("prevRev が null なら aiRev は is null", () => {
    expect(casFilters([{ index: 0, criterionId: "r", prevRev: null }])).toEqual([
      { column: "status", op: "eq", value: "partial" },
      { column: "judgments->0->>criterionId", op: "eq", value: "r" },
      { column: "judgments->0->>status", op: "eq", value: "pending" },
      { column: "judgments->0->>aiRev", op: "is", value: null },
    ]);
  });

  test("guard が 2 つなら、status は 1 回だけで、それぞれの位置の条件が続く", () => {
    const f = casFilters([
      { index: 1, criterionId: "a", prevRev: 1 },
      { index: 3, criterionId: "b", prevRev: 1 },
    ]);
    expect(f.filter((x) => x.column === "status")).toHaveLength(1);
    expect(f).toHaveLength(7);
    expect(f.map((x) => x.column)).toContain("judgments->3->>aiRev");
  });
});

describe("countReflectionAiToday", () => {
  test("今日（日本時間）の始まりの 7 日前からの全員の行を読み、数えた試行を mine と all に分ける", async () => {
    const calls: { method: string; args: unknown[] }[] = [];
    const rows = [
      {
        user_id: "user-1",
        judgments: [{ criterionId: "r", aiTries: [{ at: "2026-12-10T01:00:00.000Z", on: "2026-12-10", result: "ok" }] }],
      },
      {
        user_id: "user-2",
        judgments: [
          {
            criterionId: "r",
            aiTries: [
              { at: "2026-12-10T02:00:00.000Z", on: "2026-12-10", result: "timeout" },
              { at: "2026-12-10T02:01:00.000Z", on: "2026-12-10", result: "no_key" },
            ],
          },
        ],
      },
    ];
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "gte", "order"]) {
      builder[m] = (...args: unknown[]) => {
        calls.push({ method: m, args });
        return builder;
      };
    }
    builder.range = (...args: unknown[]) => {
      calls.push({ method: "range", args });
      return Promise.resolve({ data: rows, error: null });
    };
    const admin = { from: (t: string) => (calls.push({ method: "from", args: [t] }), builder) } as unknown as SupabaseClient;

    expect(await countReflectionAiToday(admin, "user-1", "2026-12-10")).toEqual({ mine: 1, all: 2 });
    expect(calls).toContainEqual({ method: "from", args: ["submissions"] });
    expect(calls).toContainEqual({ method: "select", args: ["user_id, judgments"] });
    // 日本時間 12/10 0:00 の 7 日前 = 12/03 0:00（+09:00）
    expect(calls).toContainEqual({ method: "gte", args: ["created_at", "2026-12-02T15:00:00.000Z"] });
    expect(calls.filter((c) => c.method === "range")[0].args).toEqual([0, 999]);
  });

  test("読めなければ投げる", async () => {
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "gte", "order"]) builder[m] = () => builder;
    builder.range = () => Promise.resolve({ data: null, error: { code: "500", message: "x" } });
    const admin = { from: () => builder } as unknown as SupabaseClient;
    await expect(countReflectionAiToday(admin, "user-1", "2026-12-10")).rejects.toThrow();
  });
});
