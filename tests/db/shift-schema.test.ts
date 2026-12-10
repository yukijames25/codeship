import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createShiftDb, readShiftSql, type ShiftDb } from "./shift-harness";

// シフトのアプリの schema.sql・upgrade-002-requests.sql・verify-002.sql を、本物の SQL（PGlite）で確かめる。
// PGlite で DB を何度も作るので、CI では 5 秒を超えることがある。
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
// 日付は private.today_jst() からの相対で作る（テストを走らせる日に左右されないように）。

const M = "00000000-0000-4000-8000-0000000000a1"; // 店長
const S1 = "00000000-0000-4000-8000-0000000000a2"; // スタッフ（名前 A をえらぶ）
const S2 = "00000000-0000-4000-8000-0000000000a3"; // スタッフ（名前 B をえらぶ）
const O = "00000000-0000-4000-8000-0000000000a4"; // 別の職場の店長

const W = "00000000-0000-4000-8000-0000000000b1";
const W2 = "00000000-0000-4000-8000-0000000000b2";

const A = "00000000-0000-4000-8000-0000000000c1";
const B = "00000000-0000-4000-8000-0000000000c2";
const C = "00000000-0000-4000-8000-0000000000c3"; // 別の職場の名前

const NINE_TABLES = [
  "workspaces",
  "workspace_members",
  "staff",
  "shifts",
  "staff_links",
  "claim_blocks",
  "shift_periods",
  "required_weekdays",
  "required_dates",
];

let t: ShiftDb;
let day: (offset: number) => string;
let shiftSeq = 0;

function newId() {
  shiftSeq += 1;
  return `00000000-0000-4000-8000-${String(shiftSeq).padStart(12, "0")}`;
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (error) {
    return String((error as { code?: string }).code);
  }
  return "ok";
}

async function messageOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (error) {
    return String((error as Error).message);
  }
  return "ok";
}

async function setupToday() {
  await t.reset();
  const { rows } = await t.db.query<{ d: string }>("select private.today_jst()::text as d");
  const today = rows[0].d;
  day = (offset: number) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };
}

/** 職場 W（M・S1・S2）と W2（O）、名前 A・B・C を管理者で作る */
async function seedWorkspaces() {
  for (const id of [M, S1, S2, O]) await t.addUser(id);
  await t.reset();
  await t.db.query(
    "insert into workspaces(id, salt, iterations, verifier) values ($1, 's', 1000, 'v'), ($2, 's', 1000, 'v')",
    [W, W2],
  );
  await t.db.query(
    `insert into workspace_members(workspace_id, user_id, role) values
       ($1, $3, 'manager'), ($1, $4, 'member'), ($1, $5, 'member'), ($2, $6, 'manager')`,
    [W, W2, M, S1, S2, O],
  );
  await t.db.query(
    `insert into staff(id, workspace_id, name_enc, key_version) values
       ($1, $4, 'v1.aaa', 1), ($2, $4, 'v1.bbb', 1), ($3, $5, 'v1.ccc', 1)`,
    [A, B, C, W, W2],
  );
}

async function insertShift(
  workspace: string,
  staff: string,
  date: string,
  start = "09:00",
  end = "17:00",
) {
  const id = newId();
  await t.db.query(
    "insert into shifts(id, workspace_id, staff_id, date, start_time, end_time) values ($1, $2, $3, $4, $5, $6)",
    [id, workspace, staff, date, start, end],
  );
  return id;
}

describe("schema.sql（新しく入れる形）", () => {
  beforeEach(async () => {
    t = await createShiftDb("fresh");
    await setupToday();
    await seedWorkspaces();
    // S1 は A、S2 は B をえらぶ
    await t.asUser(S1);
    await t.db.query("select public.claim_staff($1)", [A]);
    await t.asUser(S2);
    await t.db.query("select public.claim_staff($1)", [B]);
    // 店長が期間を作る: P1（きのうをふくむ・しめきり前）、P2（しめきりがきのう）
    await t.asUser(M);
    await t.db.query(
      `insert into shift_periods(workspace_id, start_date, end_date, deadline) values
         ($1, $2, $3, $4), ($1, $5, $6, $7)`,
      [W, day(-3), day(13), day(5), day(20), day(26), day(-1)],
    );
  });

  afterEach(async () => {
    await t.db.close();
  });

  test("9つの表すべてで RLS が有効、表の権限がはっきりしている", async () => {
    await t.reset();
    const { rows } = await t.db.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class
        where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname`,
    );
    for (const name of NINE_TABLES) {
      expect(rows.find((r) => r.relname === name)?.relrowsecurity, name).toBe(true);
    }
    const priv = await t.db.query<{ a: boolean; b: boolean; c: boolean }>(
      `select has_table_privilege('anon', 'public.shift_periods', 'select') as a,
              has_table_privilege('authenticated', 'public.staff_links', 'select') as b,
              has_table_privilege('authenticated', 'public.claim_blocks', 'select') as c`,
    );
    expect(priv.rows[0]).toEqual({ a: false, b: false, c: false });
  });

  test("スタッフが足せるのは、自分の・しめきり前の期間の・今日以後の・30分きざみの行だけ", async () => {
    await t.asUser(S1);
    expect(await codeOf(insertShift(W, A, day(1)))).toBe("ok");
    expect(await codeOf(insertShift(W, B, day(2)))).toBe("42501");
    expect(await codeOf(insertShift(W, A, day(21)))).toBe("42501"); // しめきりがきのう
    expect(await codeOf(insertShift(W, A, day(15)))).toBe("42501"); // 期間の外
    expect(await codeOf(insertShift(W, A, day(-1)))).toBe("42501"); // きのう
    expect(await codeOf(insertShift(W, A, day(2), "09:15", "17:00"))).toBe("23514");
    expect(await codeOf(insertShift(W, A, day(2), "17:00", "09:00"))).toBe("23514");
    expect(await codeOf(insertShift(W, A, day(2), "18:00", "24:00"))).toBe("ok");
    expect(await codeOf(insertShift(W, A, day(3), "24:00", "24:00"))).toBe("23514");
    expect(await codeOf(insertShift(W, A, day(1)))).toBe("23505"); // 同じ行2回目
    // 同じ日に4つまで
    for (const [s, e] of [
      ["09:00", "10:00"],
      ["10:00", "11:00"],
      ["11:00", "12:00"],
      ["12:00", "13:00"],
    ]) {
      expect(await codeOf(insertShift(W, A, day(4), s, e))).toBe("ok");
    }
    expect(await codeOf(insertShift(W, A, day(4), "13:00", "14:00"))).toBe("42501");
  });

  test("店長が外した日は、スタッフが足せない。外した行は本人と店長だけが読める", async () => {
    await t.asUser(S1);
    const id = await insertShift(W, A, day(1));
    await t.asUser(M);
    await t.db.query("update shifts set status = 'cut' where id = $1", [id]);
    await t.asUser(S1);
    expect(await codeOf(insertShift(W, A, day(1), "18:00", "20:00"))).toBe("42501");
    const mine = await t.db.query("select id from shifts where id = $1", [id]);
    expect(mine.rows).toHaveLength(1);
    await t.asUser(S2);
    const other = await t.db.query("select id from shifts where id = $1", [id]);
    expect(other.rows).toHaveLength(0);
  });

  test("店長が時間を変えると edited が立ち、戻らない。日付は変えられない。スタッフは消せない・変えられない", async () => {
    await t.asUser(S1);
    const id = await insertShift(W, A, day(1));
    await t.asUser(M);
    await t.db.query("update shifts set start_time = '10:00' where id = $1", [id]);
    let r = await t.db.query<{ edited: boolean }>("select edited from shifts where id = $1", [id]);
    expect(r.rows[0].edited).toBe(true);
    await t.db.query("update shifts set edited = false where id = $1", [id]);
    r = await t.db.query<{ edited: boolean }>("select edited from shifts where id = $1", [id]);
    expect(r.rows[0].edited).toBe(true);
    expect(await codeOf(t.db.query("update shifts set date = $2 where id = $1", [id, day(2)]))).not.toBe(
      "ok",
    );
    await t.asUser(S1);
    const del = await t.db.query("delete from shifts where id = $1", [id]);
    expect(del.affectedRows).toBe(0);
    const id2 = await insertShift(W, A, day(2));
    const upd = await t.db.query("update shifts set start_time = '10:00' where id = $1", [id2]);
    expect(upd.affectedRows).toBe(0);
    // ふつうの自分の行は、しめきり前なら消せる
    const del2 = await t.db.query("delete from shifts where id = $1", [id2]);
    expect(del2.affectedRows).toBe(1);
  });

  test("スタッフは、ひもづけ・店長の表・他人の答えにさわれない", async () => {
    // B の日を店長が外しておく
    await t.asUser(S2);
    const idB = await insertShift(W, B, day(1));
    await t.asUser(M);
    await t.db.query("update shifts set status = 'cut' where id = $1", [idB]);

    await t.asUser(S1);
    expect(await codeOf(t.db.query("select * from staff_links"))).toBe("42501");
    expect(await messageOf(t.db.query("select public.release_staff($1)", [B]))).toBe(
      "これは店長だけができます",
    );
    const locked = await t.db.query<{ v: boolean }>("select private.day_locked($1, $2) as v", [
      B,
      day(1),
    ]);
    expect(locked.rows[0].v).toBe(false);
    const rows = await t.db.query<{ v: number }>("select private.day_rows($1, $2) as v", [B, day(1)]);
    expect(rows.rows[0].v).toBe(99);
    expect(
      await codeOf(
        t.db.query(
          "insert into shift_periods(workspace_id, start_date, end_date, deadline) values ($1, $2, $2, $2)",
          [W, day(40)],
        ),
      ),
    ).toBe("42501");
    expect(
      await codeOf(
        t.db.query("insert into required_weekdays(workspace_id, weekday, required) values ($1, 1, 3)", [W]),
      ),
    ).toBe("42501");
    expect(
      await codeOf(
        t.db.query("insert into required_dates(workspace_id, date, required) values ($1, $2, 3)", [
          W,
          day(1),
        ]),
      ),
    ).toBe("42501");
    expect(
      await codeOf(
        t.db.query(
          "insert into staff(id, workspace_id, name_enc, key_version) values ($1, $2, 'v1.x', 1)",
          [newId(), W],
        ),
      ),
    ).toBe("42501");
    const members = await t.db.query<{ user_id: string }>("select user_id from workspace_members");
    expect(members.rows).toEqual([{ user_id: S1 }]);
  });

  test("店長は人数の表に書ける", async () => {
    await t.asUser(M);
    await t.db.query("insert into required_weekdays(workspace_id, weekday, required) values ($1, 1, 3)", [W]);
    await t.db.query("insert into required_dates(workspace_id, date, required) values ($1, $2, 2)", [
      W,
      day(1),
    ]);
    const r = await t.db.query("select * from required_weekdays");
    expect(r.rows).toHaveLength(1);
  });

  test("別の職場の人からは、何も見えない", async () => {
    await t.asUser(S1);
    await insertShift(W, A, day(1));
    await t.asUser(O);
    for (const table of ["shifts", "staff", "shift_periods"]) {
      const r = await t.db.query(`select * from ${table} where workspace_id = $1`, [W]);
      expect(r.rows, table).toHaveLength(0);
    }
    expect(await codeOf(t.db.query("select public.get_me($1)", [W]))).not.toBe("ok");
  });

  test("claim_staff と release_staff と list_claims", async () => {
    await t.asUser(S2);
    expect(await messageOf(t.db.query("select public.claim_staff($1)", [A]))).toBe(
      "その名前は、ほかの人がえらんでいます",
    );
    await t.asUser(S1);
    expect(await messageOf(t.db.query("select public.claim_staff($1)", [B]))).toBe(
      "その名前は、ほかの人がえらんでいます",
    );
    await t.reset();
    await t.db.query(
      "insert into staff(id, workspace_id, name_enc, key_version) values ($1, $2, 'v1.ddd', 1)",
      ["00000000-0000-4000-8000-0000000000c4", W],
    );
    await t.asUser(S1);
    expect(
      await messageOf(t.db.query("select public.claim_staff($1)", ["00000000-0000-4000-8000-0000000000c4"])),
    ).toBe("もう自分の名前をえらんでいます");
    expect(
      await messageOf(t.db.query("select public.claim_staff($1)", ["00000000-0000-4000-8000-0000000000ff"])),
    ).toBe("その名前は、えらべません。店長に聞いてください");
    expect(await messageOf(t.db.query("select public.claim_staff($1)", [C]))).toBe(
      "その名前は、えらべません。店長に聞いてください",
    );

    const claims = await t.db.query<Record<string, unknown>>(
      "select * from public.list_claims($1) order by staff_id",
      [W],
    );
    expect(claims.fields.map((f) => f.name)).toEqual(["staff_id", "mine"]);
    expect(claims.rows).toEqual([
      { staff_id: A, mine: true },
      { staff_id: B, mine: false },
    ]);

    await t.asUser(M);
    await t.db.query("select public.release_staff($1)", [A]);
    expect(await messageOf(t.db.query("select public.release_staff($1)", [A]))).toBe(
      "その名前は、まだえらばれていません",
    );
    await t.asUser(S1);
    expect(await messageOf(t.db.query("select public.claim_staff($1)", [A]))).toBe(
      "その名前は、えらべません。店長に聞いてください",
    );
    // 別の職場の店長は外せない
    await t.asUser(O);
    expect(await messageOf(t.db.query("select public.release_staff($1)", [B]))).toBe(
      "これは店長だけができます",
    );
  });

  test("期間は重ならず、31日まで。get_me は役と名前と版を返す", async () => {
    await t.asUser(M);
    expect(
      await codeOf(
        t.db.query(
          "insert into shift_periods(workspace_id, start_date, end_date, deadline) values ($1, $2, $3, $2)",
          [W, day(10), day(18)],
        ),
      ),
    ).toBe("23P01");
    expect(
      await codeOf(
        t.db.query(
          "insert into shift_periods(workspace_id, start_date, end_date, deadline) values ($1, $2, $3, $2)",
          [W, day(40), day(71)],
        ),
      ),
    ).toBe("23514");
    expect(
      await codeOf(
        t.db.query(
          "insert into shift_periods(workspace_id, start_date, end_date, deadline) values ($1, $2, $3, $2)",
          [W, day(40), day(70)],
        ),
      ),
    ).toBe("ok");
    // 別の職場なら同じ日でも作れる
    await t.asUser(O);
    expect(
      await codeOf(
        t.db.query(
          "insert into shift_periods(workspace_id, start_date, end_date, deadline) values ($1, $2, $3, $2)",
          [W2, day(10), day(18)],
        ),
      ),
    ).toBe("ok");

    await t.asUser(S1);
    const me = await t.db.query<{ v: unknown }>("select public.get_me($1) as v", [W]);
    expect(me.rows[0].v).toEqual({ role: "member", staff_id: A, schema_version: 2 });
    await t.asUser(M);
    const me2 = await t.db.query<{ v: unknown }>("select public.get_me($1) as v", [W]);
    expect(me2.rows[0].v).toEqual({ role: "manager", staff_id: null, schema_version: 2 });
  });

  test("店長は、しめきりと過ぎた日にしばられない", async () => {
    await t.asUser(M);
    expect(await codeOf(insertShift(W, B, day(21)))).toBe("ok");
    expect(await codeOf(insertShift(W, B, day(-1)))).toBe("ok");
  });
});

async function seedV1Clean() {
  await seedWorkspaces();
  await t.reset();
  await insertShift(W, A, "2026-11-01", "09:00", "17:00");
  await insertShift(W, A, "2026-11-02", "10:00", "12:00");
  await insertShift(W, B, "2026-11-01", "17:00", "22:00");
}

describe("upgrade-002-requests.sql（版1から上げる）", () => {
  afterEach(async () => {
    await t.db.close();
  });

  test("行と暗号文を変えずに上げられ、2回流せる。古い開いたポリシーは消える", async () => {
    t = await createShiftDb("v1");
    await seedV1Clean();
    await t.reset();
    await t.db.exec("create policy extra_open on shifts for insert with check (true)");
    await t.run("upgrade-002-requests.sql");
    const second = await t.run("upgrade-002-requests.sql");
    // SQL Editor で見えるように、最後の select が結果の文を返す（名前はまだだれもえらんでいない）
    expect(second.at(-1)?.rows).toEqual([{ result: "上げ終わりました（版2）。まだ名前をえらんでいない人: 3 人" }]);
    const staff = await t.db.query("select id, name_enc from staff order by id");
    expect(staff.rows).toEqual([
      { id: A, name_enc: "v1.aaa" },
      { id: B, name_enc: "v1.bbb" },
      { id: C, name_enc: "v1.ccc" },
    ]);
    const shifts = await t.db.query<{ status: string; edited: boolean }>(
      "select status, edited from shifts",
    );
    expect(shifts.rows).toHaveLength(3);
    for (const row of shifts.rows) expect(row).toEqual({ status: "active", edited: false });
    const extra = await t.db.query("select 1 from pg_policies where policyname = 'extra_open'");
    expect(extra.rows).toHaveLength(0);
  });

  const BAD: [string, [string, string][], string][] = [
    ["同じ4つの値の行", [["09:00", "17:00"], ["09:00", "17:00"]], "2 行"],
    ["09:15", [["09:15", "17:00"]], "1 行"],
    ["23:59", [["18:00", "23:59"]], "1 行"],
    ["22:00〜05:00", [["22:00", "05:00"]], "1 行"],
    ["空の時間", [["", ""]], "1 行"],
  ];
  for (const [label, rows, count] of BAD) {
    test(`止まる: ${label}`, async () => {
      t = await createShiftDb("v1");
      await seedWorkspaces();
      await t.reset();
      for (const [s, e] of rows) await insertShift(W, A, "2026-11-01", s, e);
      const message = await messageOf(t.run("upgrade-002-requests.sql"));
      expect(message).not.toBe("ok");
      expect(message).toContain(count);
      expect(message).toContain("select");
      const col = await t.db.query(
        "select 1 from information_schema.columns where table_name = 'shifts' and column_name = 'status'",
      );
      expect(col.rows).toHaveLength(0);
    });
  }
});

async function shapeOf(db: ShiftDb) {
  await db.reset();
  const q = async (sql: string) => (await db.db.query(sql)).rows;
  return {
    policies: await q(
      `select tablename, policyname, cmd, roles::text, qual, with_check from pg_policies
        where schemaname = 'public' order by tablename, policyname`,
    ),
    functions: await q(
      `select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args,
              p.prosrc, p.prosecdef, p.proconfig, p.proacl::text
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private') order by 1, 2, 3`,
    ),
    constraints: await q(
      `select conrelid::regclass::text as tbl, conname, pg_get_constraintdef(oid) as def
         from pg_constraint where connamespace = 'public'::regnamespace order by 1, 2`,
    ),
    indexes: await q(
      "select indexname, indexdef from pg_indexes where schemaname = 'public' order by indexname",
    ),
    triggers: await q(
      `select tgrelid::regclass::text as tbl, tgname from pg_trigger
        where not tgisinternal order by 1, 2`,
    ),
    grants: await q(
      `select table_name, grantee, privilege_type from information_schema.role_table_grants
        where table_schema = 'public' and grantee in ('anon', 'authenticated')
        order by 1, 2, 3`,
    ),
    schemaAcl: await q(
      "select nspname, nspacl::text from pg_namespace where nspname in ('public', 'private') order by 1",
    ),
  };
}

describe("schema.sql と upgrade の形が同じ", () => {
  test("ポリシー・関数・制約・索引・トリガー・表の権限が同じ", async () => {
    const fresh = await createShiftDb("fresh");
    const upgraded = await createShiftDb("v1");
    await upgraded.run("upgrade-002-requests.sql");
    await upgraded.run("upgrade-003-function-grants.sql");
    const a = await shapeOf(fresh);
    const b = await shapeOf(upgraded);
    expect(b.policies).toEqual(a.policies);
    expect(b.functions).toEqual(a.functions);
    expect(b.constraints).toEqual(a.constraints);
    expect(b.indexes).toEqual(a.indexes);
    expect(b.triggers).toEqual(a.triggers);
    expect(b.grants).toEqual(a.grants);
    expect(b.schemaAcl).toEqual(a.schemaAcl);
    // 名前のある決まりがそろっている
    const names = (a.constraints as { conname: string }[]).map((c) => c.conname);
    for (const name of [
      "shifts_time_format",
      "shifts_time_order",
      "shift_periods_range",
      "shift_periods_no_overlap",
    ]) {
      expect(names).toContain(name);
    }
    const idx = (a.indexes as { indexname: string }[]).map((i) => i.indexname);
    expect(idx).toContain("shifts_no_duplicate");
    expect(idx).toContain("shifts_by_day");
    await fresh.db.close();
    await upgraded.db.close();
  });
});

function stripComments(sql: string) {
  return sql.replace(/--[^\n]*/g, "");
}

describe("upgrade-002 は2回流せる書き方", () => {
  test("create / add の前に if not exists・or replace・drop if exists がある", async () => {
    const raw = await readShiftSql("upgrade-002-requests.sql");
    const sql = stripComments(raw).toLowerCase();
    expect(raw.toLowerCase()).not.toContain("service_role");
    for (const m of sql.matchAll(/create\s+(table|unique\s+index|index|schema|extension)\s+(\S+)/g)) {
      expect(m[2], m[0]).toBe("if");
    }
    expect(sql).not.toMatch(/create\s+function/);
    expect(sql).toMatch(/create\s+or\s+replace\s+function/);
    for (const m of sql.matchAll(/create\s+trigger\s+(\w+)/g)) {
      const before = sql.slice(0, m.index);
      expect(before, m[0]).toMatch(new RegExp(`drop\\s+trigger\\s+if\\s+exists\\s+${m[1]}\\b`));
    }
    for (const m of sql.matchAll(/add\s+constraint\s+(\w+)/g)) {
      const before = sql.slice(0, m.index);
      expect(before, m[0]).toMatch(new RegExp(`drop\\s+constraint\\s+if\\s+exists\\s+${m[1]}\\b`));
    }
    expect(sql).toMatch(/from\s+pg_policies/);
    expect(sql).toMatch(/drop\s+policy/);
  });

  test("schema.sql も service_role を書かない", async () => {
    const raw = await readShiftSql("schema.sql");
    expect(raw.toLowerCase()).not.toContain("service_role");
  });
});

describe("verify-002.sql（確かめの SQL）", () => {
  test("新しく入れた DB と、上げた DB で通る", async () => {
    const fresh = await createShiftDb("fresh");
    const freshResults = await fresh.run("verify-002.sql");
    expect(freshResults.at(-1)?.rows).toEqual([{ result: "確かめ OK" }]);
    const upgraded = await createShiftDb("v1");
    await upgraded.run("upgrade-002-requests.sql");
    const upgradedResults = await upgraded.run("verify-002.sql");
    expect(upgradedResults.at(-1)?.rows).toEqual([{ result: "確かめ OK" }]);
    // rollback で何も残らない
    const r = await upgraded.db.query("select 1 from auth.users");
    expect(r.rows).toHaveLength(0);
    await fresh.db.close();
    await upgraded.db.close();
  });

  test("ポリシーがゆるんでいると止まる", async () => {
    const db = await createShiftDb("fresh");
    await db.reset();
    await db.db.exec(
      "drop policy shifts_delete on shifts; create policy shifts_delete on shifts for delete using (true);",
    );
    const message = await messageOf(db.run("verify-002.sql"));
    expect(message).toContain("確かめ NG");
    await db.db.close();
  });

  test("ファイルは begin で始まり、rollback のあと結果を返す select で終わる", async () => {
    const raw = stripComments(await readFile(new URL("../../templates/shift-privacy/verify-002.sql", import.meta.url), "utf8")).trim();
    expect(raw.startsWith("begin;")).toBe(true);
    expect(raw).toMatch(/rollback;\s*select '確かめ OK' as result;$/);
  });
});
