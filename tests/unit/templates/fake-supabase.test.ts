import { beforeEach, describe, expect, it } from "vitest";
import { createClient, fakeControl, type FakeClient } from "../../helpers/fake-supabase.mjs";
import { createSupabaseBackend } from "../../../templates/shift-privacy/supabase-backend.js";

// 偽の Supabase（ブラウザのテスト用）が、templates/shift-privacy/schema.sql（版2）の決まりをまねること。
// Node では localStorage が無いので、DB とログインはメモリに入る。
const MANAGER = "manager@example.test";
const STAFF = "staff@example.test";
const STAFF2 = "staff2@example.test";
const OUTSIDER = "outsider@example.test";
const STAFF_A = "11111111-1111-4111-8111-11111111aaaa";
const STAFF_B = "22222222-2222-4222-8222-22222222bbbb";

// 日本時間 2026-12-09 12:00。期間 12/14〜12/20、しめきり 12/10。
const NOW = "2026-12-09T03:00:00Z";
const PERIOD = { start_date: "2026-12-14", end_date: "2026-12-20", deadline: "2026-12-10" };

let client: FakeClient;
let ws: string;

function uuid() {
  return crypto.randomUUID();
}

async function setupWorkspace() {
  fakeControl.signInAs(MANAGER);
  const r = await client.rpc("create_workspace", { p_salt: "salt", p_iterations: 1000, p_verifier: "verifier" });
  expect(r.error).toBeNull();
  ws = r.data as string;
  const s = await client.from("staff").insert([
    { id: STAFF_A, workspace_id: ws, name_enc: "v1.a", key_version: 1 },
    { id: STAFF_B, workspace_id: ws, name_enc: "v1.b", key_version: 1 },
  ]);
  expect(s.error).toBeNull();
  const p = await client.from("shift_periods").insert({ workspace_id: ws, ...PERIOD });
  expect(p.error).toBeNull();
  fakeControl.addMember(STAFF, ws);
  fakeControl.addMember(STAFF2, ws);
}

function shift(staffId: string, date: string, start = "09:00", end = "17:00") {
  return { id: uuid(), workspace_id: ws, staff_id: staffId, date, start_time: start, end_time: end };
}

beforeEach(async () => {
  fakeControl.reset();
  fakeControl.setNow(NOW);
  client = createClient("https://fake.supabase.test", "fake-anon-key");
  await setupWorkspace();
});

describe("RPC", () => {
  it("店長の get_me は schema_version 2・manager・staff_id null", async () => {
    fakeControl.signInAs(MANAGER);
    const r = await client.rpc("get_me", { p_workspace: ws });
    expect(r.error).toBeNull();
    expect(r.data).toEqual({ role: "manager", staff_id: null, schema_version: 2 });
  });

  it("メンバーでない人の get_me・list_claims は例外（P0001）", async () => {
    fakeControl.signInAs(OUTSIDER);
    const a = await client.rpc("get_me", { p_workspace: ws });
    expect(a.error?.code).toBe("P0001");
    expect(a.error?.message).toBe("この職場のメンバーではありません");
    const b = await client.rpc("list_claims", { p_workspace: ws });
    expect(b.error?.message).toBe("この職場のメンバーではありません");
  });

  it("スタッフが claim_staff すると get_me の staff_id が入り、list_claims は自分のものかだけを返す", async () => {
    fakeControl.signInAs(STAFF);
    expect((await client.rpc("claim_staff", { p_staff: STAFF_A })).error).toBeNull();
    const me = await client.rpc("get_me", { p_workspace: ws });
    expect(me.data).toEqual({ role: "member", staff_id: STAFF_A, schema_version: 2 });
    expect((await client.rpc("list_claims", { p_workspace: ws })).data).toEqual([{ staff_id: STAFF_A, mine: true }]);
    fakeControl.signInAs(STAFF2);
    expect((await client.rpc("list_claims", { p_workspace: ws })).data).toEqual([{ staff_id: STAFF_A, mine: false }]);
  });

  it("claim_staff の断る文は SQL と同じ", async () => {
    fakeControl.signInAs(STAFF);
    await client.rpc("claim_staff", { p_staff: STAFF_A });
    expect((await client.rpc("claim_staff", { p_staff: STAFF_B })).error?.message).toBe("もう自分の名前をえらんでいます");
    fakeControl.signInAs(STAFF2);
    expect((await client.rpc("claim_staff", { p_staff: STAFF_A })).error?.message).toBe("その名前は、ほかの人がえらんでいます");
    expect((await client.rpc("claim_staff", { p_staff: uuid() })).error?.message).toBe("その名前は、えらべません。店長に聞いてください");
    fakeControl.signInAs(OUTSIDER);
    expect((await client.rpc("claim_staff", { p_staff: STAFF_B })).error?.message).toBe("その名前は、えらべません。店長に聞いてください");
  });

  it("release_staff は店長だけ。外された人は同じ名前をえらび直せないが、ほかの名前はえらべる", async () => {
    fakeControl.signInAs(STAFF);
    await client.rpc("claim_staff", { p_staff: STAFF_A });
    const denied = await client.rpc("release_staff", { p_staff: STAFF_A });
    expect(denied.error?.message).toBe("これは店長だけができます");
    fakeControl.signInAs(MANAGER);
    expect((await client.rpc("release_staff", { p_staff: STAFF_A })).error).toBeNull();
    expect((await client.rpc("release_staff", { p_staff: STAFF_A })).error?.message).toBe("その名前は、まだえらばれていません");
    fakeControl.signInAs(STAFF);
    expect((await client.rpc("claim_staff", { p_staff: STAFF_A })).error?.message).toBe("その名前は、えらべません。店長に聞いてください");
    expect((await client.rpc("claim_staff", { p_staff: STAFF_B })).error).toBeNull();
    expect(fakeControl.dump().claim_blocks).toHaveLength(1);
  });

  it("無い rpc は PGRST202。private の助けの関数も /rpc からは呼べない", async () => {
    expect((await client.rpc("no_such_function")).error?.code).toBe("PGRST202");
    expect((await client.rpc("my_staff_id", { p_workspace: ws })).error?.code).toBe("PGRST202");
  });

  it("ログインしていないと RPC は 42501", async () => {
    await client.auth.signOut();
    expect((await client.rpc("get_me", { p_workspace: ws })).error?.code).toBe("42501");
  });
});

describe("表の権限（RLS）", () => {
  it("スタッフは staff に足せない（42501）・変えられない（0行）", async () => {
    fakeControl.signInAs(STAFF);
    const ins = await client.from("staff").insert({ id: uuid(), workspace_id: ws, name_enc: "v1.c", key_version: 1 });
    expect(ins.error?.code).toBe("42501");
    const up = await client.from("staff").update({ name_enc: "v1.zz" }).eq("id", STAFF_A).select("id");
    expect(up.error).toBeNull();
    expect(up.data).toEqual([]);
    const ups = await client.from("staff").upsert({ id: STAFF_A, workspace_id: ws, name_enc: "v1.zz", key_version: 1 });
    expect(ups.error?.code).toBe("42501");
  });

  it("workspace_members: スタッフは自分の1行だけ、店長は全員を読める", async () => {
    fakeControl.signInAs(STAFF);
    const mine = await client.from("workspace_members").select("user_id, role").eq("workspace_id", ws);
    expect(mine.data).toHaveLength(1);
    expect((mine.data as { role: string }[])[0].role).toBe("member");
    fakeControl.signInAs(MANAGER);
    expect((await client.from("workspace_members").select("*").eq("workspace_id", ws)).data).toHaveLength(3);
  });

  it("staff_links・claim_blocks はだれも直接読めない", async () => {
    fakeControl.signInAs(MANAGER);
    expect((await client.from("staff_links").select("*")).error?.code).toBe("42501");
    expect((await client.from("claim_blocks").select("*")).error?.code).toBe("42501");
  });

  it("名前をえらぶ前・他人の staff_id ではシフトを足せない（42501）。自分の名前なら足せる", async () => {
    fakeControl.signInAs(STAFF);
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15"))).error?.code).toBe("42501");
    await client.rpc("claim_staff", { p_staff: STAFF_A });
    expect((await client.from("shifts").insert(shift(STAFF_B, "2026-12-15"))).error?.code).toBe("42501");
    const ok = await client.from("shifts").insert(shift(STAFF_A, "2026-12-15"));
    expect(ok.error).toBeNull();
    const row = fakeControl.dump().shifts[0];
    expect(row.status).toBe("active");
    expect(row.edited).toBe(false);
  });

  it("期間の外・過ぎた日には足せない", async () => {
    fakeControl.signInAs(STAFF);
    await client.rpc("claim_staff", { p_staff: STAFF_A });
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-21"))).error?.code).toBe("42501");
    fakeControl.setNow("2026-12-09T03:00:00Z");
    fakeControl.signInAs(MANAGER);
    await client.from("shift_periods").insert({ workspace_id: ws, start_date: "2026-12-01", end_date: "2026-12-10", deadline: "2026-12-31" });
    fakeControl.signInAs(STAFF);
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-08"))).error?.code).toBe("42501");
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-09"))).error).toBeNull();
  });

  it("しめきりの日の終わり（日本時間）までは足せ、次の日になると 42501", async () => {
    fakeControl.signInAs(STAFF);
    await client.rpc("claim_staff", { p_staff: STAFF_A });
    fakeControl.setNow("2026-12-10T14:59:00Z");
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15"))).error).toBeNull();
    fakeControl.setNow("2026-12-10T15:00:00Z");
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-16"))).error?.code).toBe("42501");
    // 店長はいつでも足せる
    fakeControl.signInAs(MANAGER);
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-16"))).error).toBeNull();
  });

  it("店長の update は .select() で変わった行を返し、スタッフの同じ update は0行でエラーなし", async () => {
    fakeControl.signInAs(MANAGER);
    const s = shift(STAFF_A, "2026-12-15");
    await client.from("shifts").insert(s);
    fakeControl.signInAs(STAFF);
    await client.rpc("claim_staff", { p_staff: STAFF_A });
    const denied = await client.from("shifts").update({ status: "cut" }).eq("id", s.id).select("id");
    expect(denied.error).toBeNull();
    expect(denied.data).toEqual([]);
    fakeControl.signInAs(MANAGER);
    const ok = await client.from("shifts").update({ status: "cut" }).eq("id", s.id).select("id");
    expect(ok.error).toBeNull();
    expect(ok.data).toEqual([{ id: s.id }]);
  });

  it("外された行は本人と店長だけが読め、ほかのスタッフには見えない", async () => {
    fakeControl.signInAs(MANAGER);
    const s = { ...shift(STAFF_A, "2026-12-15"), status: "cut" };
    await client.from("shifts").insert(s);
    fakeControl.signInAs(STAFF);
    await client.rpc("claim_staff", { p_staff: STAFF_A });
    expect((await client.from("shifts").select("id").eq("workspace_id", ws)).data).toHaveLength(1);
    fakeControl.signInAs(STAFF2);
    expect((await client.from("shifts").select("id").eq("workspace_id", ws)).data).toHaveLength(0);
    fakeControl.signInAs(OUTSIDER);
    expect((await client.from("shifts").select("id")).data).toHaveLength(0);
  });

  it("店長が手を入れた日はスタッフが足せない。時間を変えた行は取り消せない（0行）。ふつうの行は取り消せる", async () => {
    fakeControl.signInAs(STAFF);
    await client.rpc("claim_staff", { p_staff: STAFF_A });
    const mine = shift(STAFF_A, "2026-12-15");
    const other = shift(STAFF_A, "2026-12-16");
    await client.from("shifts").insert([mine, other]);
    fakeControl.signInAs(MANAGER);
    await client.from("shifts").update({ start_time: "10:00" }).eq("id", mine.id);
    expect(fakeControl.dump().shifts.find((r) => r.id === mine.id)?.edited).toBe(true);
    fakeControl.signInAs(STAFF);
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15", "18:00", "20:00"))).error?.code).toBe("42501");
    const del = await client.from("shifts").delete().eq("id", mine.id).select("id");
    expect(del.error).toBeNull();
    expect(del.data).toEqual([]);
    const del2 = await client.from("shifts").delete().eq("id", other.id).select("id");
    expect(del2.data).toEqual([{ id: other.id }]);
  });

  it("同じ人・同じ日は4行まで（5つめは 42501）", async () => {
    fakeControl.signInAs(STAFF);
    await client.rpc("claim_staff", { p_staff: STAFF_A });
    for (const [a, b] of [["08:00", "09:00"], ["09:00", "10:00"], ["10:00", "11:00"], ["11:00", "12:00"]]) {
      expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15", a, b))).error).toBeNull();
    }
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15", "12:00", "13:00"))).error?.code).toBe("42501");
  });

  it("shift_periods・required_* はスタッフが書けない（insert 42501・update 0行）", async () => {
    fakeControl.signInAs(STAFF);
    expect((await client.from("shift_periods").insert({ workspace_id: ws, start_date: "2027-01-01", end_date: "2027-01-02", deadline: "2026-12-31" })).error?.code).toBe("42501");
    const up = await client.from("shift_periods").update({ deadline: "2026-12-31" }).eq("workspace_id", ws).select("id");
    expect(up.data).toEqual([]);
    expect((await client.from("required_weekdays").insert({ workspace_id: ws, weekday: 1, required: 2 })).error?.code).toBe("42501");
    expect((await client.from("shift_periods").select("id").eq("workspace_id", ws)).data).toHaveLength(1);
  });
});

describe("検査・一意・除外・トリガー", () => {
  it("同じシフトは 23505。時間が重なるだけの行は入る", async () => {
    fakeControl.signInAs(MANAGER);
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15"))).error).toBeNull();
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15"))).error?.code).toBe("23505");
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15", "10:00", "12:00"))).error).toBeNull();
  });

  it("時間の形と順は 23514（30分きざみ、終了だけ 24:00）", async () => {
    fakeControl.signInAs(MANAGER);
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15", "09:15", "17:00"))).error?.code).toBe("23514");
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15", "17:00", "09:00"))).error?.code).toBe("23514");
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15", "24:00", "24:00"))).error?.code).toBe("23514");
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15", "山田", "24:00"))).error?.code).toBe("23514");
    expect((await client.from("shifts").insert(shift(STAFF_A, "2026-12-15", "22:00", "24:00"))).error).toBeNull();
  });

  it("期間の重なりは 23P01、32日以上は 23514", async () => {
    fakeControl.signInAs(MANAGER);
    const overlap = await client.from("shift_periods").insert({ workspace_id: ws, start_date: "2026-12-20", end_date: "2026-12-25", deadline: "2026-12-15" });
    expect(overlap.error?.code).toBe("23P01");
    const long = await client.from("shift_periods").insert({ workspace_id: ws, start_date: "2027-01-01", end_date: "2027-02-01", deadline: "2026-12-15" });
    expect(long.error?.code).toBe("23514");
    const ok = await client.from("shift_periods").insert({ workspace_id: ws, start_date: "2027-01-01", end_date: "2027-01-31", deadline: "2026-12-15" });
    expect(ok.error).toBeNull();
  });

  it("shifts_guard: 日付と人は店長でも変えられない。edited は false に戻らない", async () => {
    fakeControl.signInAs(MANAGER);
    const s = shift(STAFF_A, "2026-12-15");
    await client.from("shifts").insert(s);
    const moved = await client.from("shifts").update({ date: "2026-12-16" }).eq("id", s.id).select("id");
    expect(moved.error?.code).toBe("P0001");
    expect(moved.error?.message).toBe("シフトの日付と人は変えられません。取り消してから入れ直してください");
    await client.from("shifts").update({ end_time: "18:00" }).eq("id", s.id);
    await client.from("shifts").update({ edited: false, status: "cut" }).eq("id", s.id);
    const row = fakeControl.dump().shifts[0];
    expect(row.edited).toBe(true);
    expect(row.status).toBe("cut");
  });

  it("required_weekdays の upsert(onConflict) は同じ曜日を上書きし、範囲の外は 23514", async () => {
    fakeControl.signInAs(MANAGER);
    await client.from("required_weekdays").upsert({ workspace_id: ws, weekday: 1, required: 2 }, { onConflict: "workspace_id,weekday" });
    await client.from("required_weekdays").upsert({ workspace_id: ws, weekday: 1, required: 3 }, { onConflict: "workspace_id,weekday" });
    expect(fakeControl.dump().required_weekdays).toEqual([{ workspace_id: ws, weekday: 1, required: 3 }]);
    expect((await client.from("required_weekdays").upsert({ workspace_id: ws, weekday: 7, required: 1 }, { onConflict: "workspace_id,weekday" })).error?.code).toBe("23514");
    expect((await client.from("required_dates").upsert({ workspace_id: ws, date: "2026-12-15", required: 100 }, { onConflict: "workspace_id,date" })).error?.code).toBe("23514");
  });

  it("staff を消すと、そのシフトとひもづけも消える", async () => {
    fakeControl.signInAs(STAFF);
    await client.rpc("claim_staff", { p_staff: STAFF_A });
    await client.from("shifts").insert(shift(STAFF_A, "2026-12-15"));
    fakeControl.signInAs(MANAGER);
    const del = await client.from("staff").delete().eq("id", STAFF_A).select("id");
    expect(del.data).toEqual([{ id: STAFF_A }]);
    const db = fakeControl.dump();
    expect(db.shifts).toHaveLength(0);
    expect(db.staff_links).toHaveLength(0);
  });
});

describe("クエリ", () => {
  it("range(from, to) は並べたあとの範囲を返す", async () => {
    fakeControl.signInAs(MANAGER);
    for (const d of ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"]) await client.from("shifts").insert(shift(STAFF_A, d));
    const r = await client.from("shifts").select("date").eq("workspace_id", ws).order("date").range(1, 2);
    expect(r.data).toEqual([{ date: "2026-12-15" }, { date: "2026-12-16" }]);
  });

  it("supabase-backend と組み合わせて動く", async () => {
    fakeControl.signInAs(STAFF);
    const backend = createSupabaseBackend(client, ws);
    expect(await backend.getMe()).toEqual({ role: "member", staffId: null, trial: false });
    await backend.claimStaff(STAFF_A);
    await backend.putShift({ id: uuid(), staffId: STAFF_A, date: "2026-12-15", start: "09:00", end: "17:00" });
    const rows = await backend.listShifts("2026-12-14", "2026-12-20");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ staffId: STAFF_A, status: "active", edited: false });
    expect(await backend.listPeriods()).toHaveLength(1);
    await expect(backend.setShiftStatus(rows[0].id, "cut")).rejects.toThrow("しめきりを過ぎているか");
  });
});
