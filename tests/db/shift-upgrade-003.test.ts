import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, test, vi } from "vitest";
import { CASES } from "../helpers/shift-permission-cases";
import { createShiftDb, readShiftSql, type ShiftDb } from "./shift-harness";
import { M, SA, W, runPermissionCase, seedPermissionWorkspace } from "./shift-permission-run";

// upgrade-003-function-grants.sql（is_member・is_manager を anon が呼べないようにする）と verify-003.sql を確かめる。
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const OTHER_WS = "00000000-0000-4000-8000-0000000000b9";

const opened: ShiftDb[] = [];
async function open(from: "fresh" | "v1"): Promise<ShiftDb> {
  const db = await createShiftDb(from);
  opened.push(db);
  return db;
}
afterEach(async () => {
  for (const db of opened.splice(0)) await db.db.close();
});

/** 版1 → upgrade-002 まで流した DB（今、学習者が持っている形） */
async function version2(): Promise<ShiftDb> {
  const t = await open("v1");
  await t.run("upgrade-002-requests.sql");
  return t;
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

/** ログインしていない人（anon）として関数を呼ぶ */
async function callAsAnon(t: ShiftDb, fn: "is_member" | "is_manager") {
  await t.reset();
  await t.db.exec("set role anon");
  try {
    return await t.db.query<{ v: boolean }>(`select public.${fn}($1) as v`, [W]);
  } finally {
    await t.reset();
  }
}

async function callAsUser(t: ShiftDb, user: string, fn: "is_member" | "is_manager", ws: string) {
  await t.asUser(user);
  try {
    return (await t.db.query<{ v: boolean }>(`select public.${fn}($1) as v`, [ws])).rows[0].v;
  } finally {
    await t.reset();
  }
}

async function outcomes(t: ShiftDb) {
  const out: string[] = [];
  for (const c of CASES) out.push(`${c.name}: ${await runPermissionCase(t, c)}`);
  return out;
}

describe("upgrade-003-function-grants.sql（関数の権限をしめる）", () => {
  test("上げる前は、anon が is_member・is_manager を呼べてしまう（今の抜け）", async () => {
    const t = await version2();
    await seedPermissionWorkspace(t);
    expect(await codeOf(callAsAnon(t, "is_member"))).toBe("ok");
    expect(await codeOf(callAsAnon(t, "is_manager"))).toBe("ok");
  });

  test("上げると anon は permission denied。ログインした人は呼べる。2回流せる", async () => {
    const t = await version2();
    await seedPermissionWorkspace(t);
    const first = await t.run("upgrade-003-function-grants.sql");
    expect(first.at(-1)?.rows).toEqual([{ result: "上げ終わりました（版3の権限）" }]);
    const second = await t.run("upgrade-003-function-grants.sql");
    expect(second.at(-1)?.rows).toEqual([{ result: "上げ終わりました（版3の権限）" }]);

    expect(await codeOf(callAsAnon(t, "is_member"))).toBe("42501");
    expect(await codeOf(callAsAnon(t, "is_manager"))).toBe("42501");

    expect(await callAsUser(t, M, "is_member", W)).toBe(true);
    expect(await callAsUser(t, M, "is_manager", W)).toBe(true);
    expect(await callAsUser(t, SA, "is_member", W)).toBe(true);
    expect(await callAsUser(t, SA, "is_manager", W)).toBe(false);
    expect(await callAsUser(t, SA, "is_member", OTHER_WS)).toBe(false);
  });

  test("上げる前と後で、店長とスタッフのシフトの読み書きが同じに動く", async () => {
    const t = await version2();
    await seedPermissionWorkspace(t);
    const before = await outcomes(t);
    await t.run("upgrade-003-function-grants.sql");
    const after = await outcomes(t);
    expect(after).toEqual(before);
    expect(after).toEqual(CASES.map((c) => `${c.name}: ${c.expect}`));
  });

  test("upgrade-002 を流していない DB では、何も変えずに止まる", async () => {
    const t = await open("v1");
    const message = await messageOf(t.run("upgrade-003-function-grants.sql"));
    expect(message).toContain("先に upgrade-002 を流してください");
    // 何も変わっていない（anon はまだ呼べる）
    expect(await codeOf(callAsAnon(t, "is_member"))).toBe("ok");
  });

  test("行に触らない・関数の中身を書き直さない・service_role を書かない", async () => {
    const raw = await readShiftSql("upgrade-003-function-grants.sql");
    const sql = raw.replace(/--[^\n]*/g, "").toLowerCase();
    expect(raw.toLowerCase()).not.toContain("service_role");
    expect(sql).not.toMatch(/\b(insert|update|delete)\s/);
    expect(sql).not.toMatch(/create\s+(or\s+replace\s+)?function/);
    expect(sql.trim().startsWith("begin;")).toBe(true);
    expect(sql).toMatch(/commit;/);
  });
});

describe("schema.sql（新しく入れる形）", () => {
  test("anon は is_member・is_manager を呼べない。ログインした人は呼べる", async () => {
    const t = await open("fresh");
    await seedPermissionWorkspace(t);
    expect(await codeOf(callAsAnon(t, "is_member"))).toBe("42501");
    expect(await codeOf(callAsAnon(t, "is_manager"))).toBe("42501");
    expect(await callAsUser(t, M, "is_manager", W)).toBe(true);
  });
});

describe("verify-003.sql（確かめの SQL）", () => {
  const expectedRows = [
    { fn: "is_manager", role: "anon", can_call: false },
    { fn: "is_manager", role: "authenticated", can_call: true },
    { fn: "is_member", role: "anon", can_call: false },
    { fn: "is_member", role: "authenticated", can_call: true },
  ];

  test("新しく入れた DB と、上げた DB で通り、4行を出す", async () => {
    const fresh = await open("fresh");
    expect((await fresh.run("verify-003.sql")).at(-1)?.rows).toEqual(expectedRows);
    const upgraded = await version2();
    await upgraded.run("upgrade-003-function-grants.sql");
    expect((await upgraded.run("verify-003.sql")).at(-1)?.rows).toEqual(expectedRows);
  });

  test("上げる前の DB では「確かめ NG」で止まる", async () => {
    const t = await version2();
    expect(await messageOf(t.run("verify-003.sql"))).toContain("確かめ NG");
  });

  test("読むだけ（行・権限を変えない）", async () => {
    const raw = (await readFile(new URL("../../templates/shift-privacy/verify-003.sql", import.meta.url), "utf8"))
      .replace(/--[^\n]*/g, "")
      .toLowerCase();
    expect(raw).not.toMatch(/\b(insert|update|delete|grant|revoke|create|drop|alter)\s/);
  });
});
