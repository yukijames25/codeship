import { describe, expect, it } from "vitest";
import { createMemoryBackend } from "../../../templates/shift-privacy/memory-backend.js";
import { createSupabaseBackend } from "../../../templates/shift-privacy/supabase-backend.js";
import { createClient, fakeControl } from "../../helpers/fake-supabase.mjs";
import {
  CASES,
  NOW,
  addTimes,
  dayFrom,
  outcomeOf,
  periodOfTarget,
  targetRowIndex,
  tempTimes,
  type Actor,
  type PermissionCase,
} from "../../helpers/shift-permission-cases";

// 権限のケース表（tests/helpers/shift-permission-cases.ts）を、お試し（memory-backend）と
// 偽の Supabase（supabase-backend + fake-supabase）に流す。本物の SQL は tests/db/shift-permission-parity.test.ts。
// くらべるのは「通す・断る」だけ（文はくらべない）。

const STAFF_A = "11111111-1111-4111-8111-11111111aaaa";
const STAFF_B = "22222222-2222-4222-8222-22222222bbbb";
const MANAGER_EMAIL = "manager@example.test";
const STAFF_A_EMAIL = "staff@example.test";
const STAFF_B_EMAIL = "staff2@example.test";

const staffIdOf = (s: "A" | "B") => (s === "A" ? STAFF_A : STAFF_B);

/** memory と supabase が同じ名前で持つ、ここで使う操作。 */
type Ops = {
  putShift(row: { id: string; staffId: string; date: string; start: string; end: string }): Promise<void>;
  deleteShift(id: string): Promise<void>;
  setShiftStatus(id: string, status: string): Promise<void>;
  setShiftTime(id: string, start: string, end: string): Promise<void>;
  putPeriod(p: { start: string; end: string; deadline: string }): Promise<void>;
  putDateRequired(date: string, required: number): Promise<void>;
};

/** 店長として期間と行を入れ、行の id を返す。 */
async function seed(backend: Ops, c: PermissionCase): Promise<string[]> {
  for (const p of c.setup.periods) {
    await backend.putPeriod({ start: dayFrom(p.startOffset), end: dayFrom(p.endOffset), deadline: dayFrom(p.deadlineOffset) });
  }
  const ids: string[] = [];
  for (const [i, r] of c.setup.rows.entries()) {
    const id = crypto.randomUUID();
    const first = r.edited ? tempTimes(i) : { start: r.start, end: r.end };
    await backend.putShift({ id, staffId: staffIdOf(r.staff), date: dayFrom(r.dayOffset), ...first });
    if (r.edited) await backend.setShiftTime(id, r.start, r.end);
    if (r.status === "cut") await backend.setShiftStatus(id, "cut");
    ids.push(id);
  }
  return ids;
}

/** ケースの操作を、今の役で走らせる。 */
function runOp(backend: Ops, c: PermissionCase, ids: string[]): Promise<unknown> {
  const t = c.target;
  switch (c.op) {
    case "add":
      return backend.putShift({ id: crypto.randomUUID(), staffId: staffIdOf(t.staff), date: dayFrom(t.dayOffset), ...addTimes(c) });
    case "cancel":
      return backend.deleteShift(ids[targetRowIndex(c)]);
    case "cut":
      return backend.setShiftStatus(ids[targetRowIndex(c)], "cut");
    case "time":
      return backend.setShiftTime(ids[targetRowIndex(c)], t.start ?? "10:00", t.end ?? "12:00");
    case "period":
      return backend.putPeriod(periodOfTarget(c));
    case "required":
      return backend.putDateRequired(dayFrom(t.dayOffset), 2);
  }
}

describe("権限のケース表そのもの", () => {
  it("30件以上あり、名前が重ならず、どの操作にも通す・断るの両方がある（period・required の通すは店長）", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(30);
    expect(new Set(CASES.map((c) => c.name)).size).toBe(CASES.length);
    for (const op of ["add", "cancel", "cut", "time", "period", "required"] as const) {
      const mine = CASES.filter((c) => c.op === op);
      expect(mine.some((c) => c.expect === "allow"), op).toBe(true);
      expect(mine.some((c) => c.expect === "deny"), op).toBe(true);
    }
  });
});

describe("お試し（memory-backend）", () => {
  it.each(CASES)("$name → $expect", async (c) => {
    const backend = createMemoryBackend({ role: "manager", staffId: null, now: () => NOW });
    const ids = await seed(backend, c);
    const me: Record<Actor, ["manager" | "member", string | null]> = {
      manager: ["manager", null],
      staffA: ["member", STAFF_A],
      staffB: ["member", STAFF_B],
    };
    backend.__setMe(...me[c.actor]);
    expect(await outcomeOf(() => runOp(backend, c, ids))).toBe(c.expect);
  });
});

describe("偽の Supabase（supabase-backend + fake-supabase）", () => {
  it.each(CASES)("$name → $expect", async (c) => {
    fakeControl.reset();
    fakeControl.setNow(NOW.toISOString());
    const client = createClient("https://fake.supabase.test", "fake-anon-key");
    fakeControl.signInAs(MANAGER_EMAIL);
    const ws = await client.rpc("create_workspace", { p_salt: "salt", p_iterations: 1000, p_verifier: "verifier" });
    expect(ws.error).toBeNull();
    const workspaceId = ws.data as string;
    const staff = await client.from("staff").insert([
      { id: STAFF_A, workspace_id: workspaceId, name_enc: "v1.a", key_version: 1 },
      { id: STAFF_B, workspace_id: workspaceId, name_enc: "v1.b", key_version: 1 },
    ]);
    expect(staff.error).toBeNull();
    fakeControl.addMember(STAFF_A_EMAIL, workspaceId);
    fakeControl.addMember(STAFF_B_EMAIL, workspaceId);
    fakeControl.signInAs(STAFF_A_EMAIL);
    expect((await client.rpc("claim_staff", { p_staff: STAFF_A })).error).toBeNull();
    fakeControl.signInAs(STAFF_B_EMAIL);
    expect((await client.rpc("claim_staff", { p_staff: STAFF_B })).error).toBeNull();

    fakeControl.signInAs(MANAGER_EMAIL);
    const backend = createSupabaseBackend(client, workspaceId);
    const ids = await seed(backend, c);
    const email: Record<Actor, string> = { manager: MANAGER_EMAIL, staffA: STAFF_A_EMAIL, staffB: STAFF_B_EMAIL };
    fakeControl.signInAs(email[c.actor]);
    expect(await outcomeOf(() => runOp(backend, c, ids))).toBe(c.expect);
  });
});
