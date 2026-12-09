import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CASES,
  TODAY,
  addTimes,
  dayFrom,
  outcomeOf,
  periodOfTarget,
  targetRowIndex,
  type Actor,
  type PermissionCase,
} from "../helpers/shift-permission-cases";
import { createShiftDb, type ShiftDb } from "./shift-harness";

// 権限のケース表（tests/helpers/shift-permission-cases.ts）を、本物の schema.sql（PGlite）に流す。
// お試し・偽の Supabase は tests/unit/templates/shift-permission-parity.test.ts。
// くらべるのは「通す・断る」だけ。ここが正（ずれたら rules.js・local-backend・fake を直す）。
// ケースごとに begin → 管理者で setup → その人として操作 → rollback。

const M = "00000000-0000-4000-8000-0000000000a1"; // 店長
const SA = "00000000-0000-4000-8000-0000000000a2"; // 名前 A をえらんだスタッフ
const SB = "00000000-0000-4000-8000-0000000000a3"; // 名前 B をえらんだスタッフ
const W = "00000000-0000-4000-8000-0000000000b1";
const A = "00000000-0000-4000-8000-0000000000c1";
const B = "00000000-0000-4000-8000-0000000000c2";

const USER: Record<Actor, string> = { manager: M, staffA: SA, staffB: SB };
const staffIdOf = (s: "A" | "B") => (s === "A" ? A : B);

let t: ShiftDb;

beforeAll(async () => {
  t = await createShiftDb("fresh");
  for (const id of [M, SA, SB]) await t.addUser(id);
  await t.reset();
  await t.db.query("insert into workspaces(id, salt, iterations, verifier) values ($1, 's', 1000, 'v')", [W]);
  await t.db.query(
    "insert into workspace_members(workspace_id, user_id, role) values ($1, $2, 'manager'), ($1, $3, 'member'), ($1, $4, 'member')",
    [W, M, SA, SB],
  );
  await t.db.query(
    "insert into staff(id, workspace_id, name_enc, key_version) values ($1, $3, 'v1.aaa', 1), ($2, $3, 'v1.bbb', 1)",
    [A, B, W],
  );
  await t.asUser(SA);
  await t.db.query("select public.claim_staff($1)", [A]);
  await t.asUser(SB);
  await t.db.query("select public.claim_staff($1)", [B]);
  await t.reset();
}, 60_000);

afterAll(async () => {
  await t.db.close();
});

/** 管理者として期間と行を入れ、行の id を返す（トランザクションの中で呼ぶ）。 */
async function seed(c: PermissionCase): Promise<string[]> {
  for (const p of c.setup.periods) {
    await t.db.query("insert into shift_periods(workspace_id, start_date, end_date, deadline) values ($1, $2, $3, $4)", [
      W,
      dayFrom(p.startOffset),
      dayFrom(p.endOffset),
      dayFrom(p.deadlineOffset),
    ]);
  }
  const ids: string[] = [];
  for (const r of c.setup.rows) {
    const id = crypto.randomUUID();
    await t.db.query(
      `insert into shifts(id, workspace_id, staff_id, date, start_time, end_time, status, edited)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, W, staffIdOf(r.staff), dayFrom(r.dayOffset), r.start, r.end, r.status, r.edited],
    );
    ids.push(id);
  }
  return ids;
}

/** 変えた行が無ければ、断られたものとして投げる（RLS は 0 行で断ることがある）。 */
async function changed(sql: string, params: unknown[]): Promise<void> {
  const { rows } = await t.db.query(sql, params);
  if (rows.length === 0) throw new Error("0 行");
}

function runOp(c: PermissionCase, ids: string[]): Promise<unknown> {
  const tg = c.target;
  switch (c.op) {
    case "add": {
      const { start, end } = addTimes(c);
      return t.db.query(
        "insert into shifts(id, workspace_id, staff_id, date, start_time, end_time) values ($1, $2, $3, $4, $5, $6)",
        [crypto.randomUUID(), W, staffIdOf(tg.staff), dayFrom(tg.dayOffset), start, end],
      );
    }
    case "cancel":
      return changed("delete from shifts where id = $1 returning id", [ids[targetRowIndex(c)]]);
    case "cut":
      return changed("update shifts set status = 'cut' where id = $1 returning id", [ids[targetRowIndex(c)]]);
    case "time":
      return changed("update shifts set start_time = $2, end_time = $3 where id = $1 returning id", [
        ids[targetRowIndex(c)],
        tg.start ?? "10:00",
        tg.end ?? "12:00",
      ]);
    case "period": {
      const p = periodOfTarget(c);
      return t.db.query("insert into shift_periods(workspace_id, start_date, end_date, deadline) values ($1, $2, $3, $4)", [
        W,
        p.start,
        p.end,
        p.deadline,
      ]);
    }
    case "required":
      return t.db.query(
        `insert into required_dates(workspace_id, date, required) values ($1, $2, 2)
         on conflict (workspace_id, date) do update set required = excluded.required`,
        [W, dayFrom(tg.dayOffset)],
      );
  }
}

describe("本物の SQL（schema.sql を PGlite で）", () => {
  it("DB の日本の今日が、ケース表の今日と同じ", async () => {
    await t.reset();
    const { rows } = await t.db.query<{ d: string }>("select private.today_jst()::text as d");
    expect(rows[0].d).toBe(TODAY);
  });

  it.each(CASES)("$name → $expect", async (c) => {
    await t.reset();
    await t.db.exec("begin");
    try {
      const ids = await seed(c);
      await t.asUser(USER[c.actor]);
      expect(await outcomeOf(() => runOp(c, ids))).toBe(c.expect);
    } finally {
      await t.db.exec("rollback");
      await t.reset();
    }
  });
});
