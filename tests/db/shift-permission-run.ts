import {
  addTimes,
  dayFrom,
  outcomeOf,
  periodOfTarget,
  targetRowIndex,
  type Actor,
  type PermissionCase,
} from "../helpers/shift-permission-cases";
import type { ShiftDb } from "./shift-harness";

// 権限のケース表（tests/helpers/shift-permission-cases.ts）を、PGlite の DB に流すための部品。
// shift-permission-parity.test.ts（schema.sql）と shift-upgrade-003.test.ts（上げた DB）で使う。

export const M = "00000000-0000-4000-8000-0000000000a1"; // 店長
export const SA = "00000000-0000-4000-8000-0000000000a2"; // 名前 A をえらんだスタッフ
export const SB = "00000000-0000-4000-8000-0000000000a3"; // 名前 B をえらんだスタッフ
export const W = "00000000-0000-4000-8000-0000000000b1";
export const A = "00000000-0000-4000-8000-0000000000c1";
export const B = "00000000-0000-4000-8000-0000000000c2";

const USER: Record<Actor, string> = { manager: M, staffA: SA, staffB: SB };
const staffIdOf = (s: "A" | "B") => (s === "A" ? A : B);

/** 職場 W・店長 M・スタッフ SA（名前 A）・SB（名前 B）を作り、本人が名前をえらんだ形にする */
export async function seedPermissionWorkspace(t: ShiftDb): Promise<void> {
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
}

/** 管理者として期間と行を入れ、行の id を返す（トランザクションの中で呼ぶ）。 */
async function seed(t: ShiftDb, c: PermissionCase): Promise<string[]> {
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
async function changed(t: ShiftDb, sql: string, params: unknown[]): Promise<void> {
  const { rows } = await t.db.query(sql, params);
  if (rows.length === 0) throw new Error("0 行");
}

function runOp(t: ShiftDb, c: PermissionCase, ids: string[]): Promise<unknown> {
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
      return changed(t, "delete from shifts where id = $1 returning id", [ids[targetRowIndex(c)]]);
    case "cut":
      return changed(t, "update shifts set status = 'cut' where id = $1 returning id", [ids[targetRowIndex(c)]]);
    case "time":
      return changed(t, "update shifts set start_time = $2, end_time = $3 where id = $1 returning id", [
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

/** 1つのケースを begin → 管理者で setup → その人として操作 → rollback で流し、通ったか断られたかを返す */
export async function runPermissionCase(t: ShiftDb, c: PermissionCase): Promise<"allow" | "deny"> {
  await t.reset();
  await t.db.exec("begin");
  try {
    const ids = await seed(t, c);
    await t.asUser(USER[c.actor]);
    return await outcomeOf(() => runOp(t, c, ids));
  } finally {
    await t.db.exec("rollback");
    await t.reset();
  }
}
