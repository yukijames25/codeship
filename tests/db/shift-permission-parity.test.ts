import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CASES, TODAY } from "../helpers/shift-permission-cases";
import { createShiftDb, type ShiftDb } from "./shift-harness";
import { runPermissionCase, seedPermissionWorkspace } from "./shift-permission-run";

// 権限のケース表（tests/helpers/shift-permission-cases.ts）を、本物の schema.sql（PGlite）に流す。
// お試し・偽の Supabase は tests/unit/templates/shift-permission-parity.test.ts。
// くらべるのは「通す・断る」だけ。ここが正（ずれたら rules.js・local-backend・fake を直す）。
// ケースごとに begin → 管理者で setup → その人として操作 → rollback（tests/db/shift-permission-run.ts）。

let t: ShiftDb;

beforeAll(async () => {
  t = await createShiftDb("fresh");
  await seedPermissionWorkspace(t);
}, 60_000);

afterAll(async () => {
  await t.db.close();
});

describe("本物の SQL（schema.sql を PGlite で）", () => {
  it("DB の日本の今日が、ケース表の今日と同じ", async () => {
    await t.reset();
    const { rows } = await t.db.query<{ d: string }>("select private.today_jst()::text as d");
    expect(rows[0].d).toBe(TODAY);
  });

  it.each(CASES)("$name → $expect", async (c) => {
    expect(await runPermissionCase(t, c)).toBe(c.expect);
  });
});
