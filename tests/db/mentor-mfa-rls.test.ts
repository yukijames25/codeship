import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createTestDb, type TestDb } from "./harness";

// メンターの二段階認証の DB 側の守り（20261213000000_mentor_mfa.sql）。
// is_mentor() が aal2 を求めるので、aal1 のメンターには他人の行が見えない。

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const M = "00000000-0000-4000-8000-00000000000c";

const MIGRATION_URL = new URL(
  "../../supabase/migrations/20261213000000_mentor_mfa.sql",
  import.meta.url,
);

let t: TestDb;

async function addUser(id: string) {
  await t.reset();
  await t.db.query("insert into auth.users(id, email, raw_user_meta_data) values ($1, $2, $3)", [
    id,
    `${id}@example.test`,
    {},
  ]);
}

async function insertSubmission(userId: string) {
  await t.asService();
  await t.db.query(
    `insert into submissions(user_id, assignment_id, content_version, run_result, judgments, score, max_score, status)
     values ($1, 'html-01', 'v1', '{}', '[]', 80, 100, 'graded')`,
    [userId],
  );
}

async function visibleUserIds(table: "submissions" | "profiles") {
  const column = table === "profiles" ? "id" : "user_id";
  const { rows } = await t.db.query<{ uid: string }>(
    `select ${column}::text as uid from ${table} order by 1`,
  );
  return rows.map((r) => r.uid);
}

beforeEach(async () => {
  t = await createTestDb();
  await addUser(A);
  await addUser(B);
  await addUser(M);
  await t.db.query("update profiles set role = 'mentor' where id = $1", [M]);
  await insertSubmission(A);
  await insertSubmission(B);
  await insertSubmission(M);
  await t.applyMentorMfa();
});

afterEach(async () => {
  await t?.db.close();
});

describe("メンター", () => {
  test("aal1 では他人の提出が見えず、自分の profiles の行だけ読める", async () => {
    await t.asUser(M, { aal: "aal1" });
    expect(await visibleUserIds("submissions")).toEqual([M]);
    expect(await visibleUserIds("profiles")).toEqual([M]);
  });

  test("aal の指定がない（既定の aal1）ときも他人の提出は見えない", async () => {
    await t.asUser(M);
    expect(await visibleUserIds("submissions")).toEqual([M]);
  });

  test("aal2 なら全員の提出と profiles が読める", async () => {
    await t.asUser(M, { aal: "aal2" });
    expect(await visibleUserIds("submissions")).toEqual([A, B, M].sort());
    expect(await visibleUserIds("profiles")).toEqual([A, B, M].sort());
  });

  test("aal2 なら is_mentor() は true、aal1 なら false", async () => {
    await t.asUser(M, { aal: "aal2" });
    let { rows } = await t.db.query<{ v: boolean }>("select public.is_mentor() as v");
    expect(rows[0].v).toBe(true);
    await t.asUser(M, { aal: "aal1" });
    ({ rows } = await t.db.query<{ v: boolean }>("select public.is_mentor() as v"));
    expect(rows[0].v).toBe(false);
  });
});

describe("学習者", () => {
  for (const aal of ["aal1", "aal2"] as const) {
    test(`${aal} でも自分の行だけ読める（他人は0行）`, async () => {
      await t.asUser(A, { aal });
      expect(await visibleUserIds("submissions")).toEqual([A]);
      expect(await visibleUserIds("profiles")).toEqual([A]);
      const { rows } = await t.db.query<{ v: boolean }>("select public.is_mentor() as v");
      expect(rows[0].v).toBe(false);
    });
  }
});

describe("migration", () => {
  test("2回流してもエラーにならない", async () => {
    await expect(t.applyMentorMfa()).resolves.toBeUndefined();
    await t.asUser(M, { aal: "aal1" });
    expect(await visibleUserIds("submissions")).toEqual([M]);
  });

  test("流す前（既定の createTestDb）は aal1 のメンターでも全員読める（今までどおり）", async () => {
    const before = await createTestDb();
    try {
      await before.reset();
      for (const id of [A, M]) {
        await before.db.query("insert into auth.users(id, email, raw_user_meta_data) values ($1, $2, '{}')", [
          id,
          `${id}@example.test`,
        ]);
      }
      await before.db.query("update profiles set role = 'mentor' where id = $1", [M]);
      await before.asUser(M, { aal: "aal1" });
      const { rows } = await before.db.query<{ id: string }>("select id::text as id from profiles order by 1");
      expect(rows.map((r) => r.id)).toEqual([A, M]);
    } finally {
      await before.db.close();
    }
  });

  test("先頭のコメントに流す順番と戻す SQL（r1 と同じ本文）がある", async () => {
    const sql = await readFile(MIGRATION_URL, "utf8");
    expect(sql.match(/create or replace function public\.is_mentor\(\)/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(sql).toContain("流す順番");
    expect(sql).toContain("戻す SQL");
    // 戻す SQL は aal を見ない（コメントの中の本文）
    const header = sql.slice(0, sql.indexOf("\ncreate or replace function"));
    expect(header).toContain("--   create or replace function public.is_mentor()");
    expect(header).not.toMatch(/--\s+select coalesce\(\(select auth\.jwt\(\)\)/);
  });

  test("コメントの戻す SQL を流すと、aal1 のメンターでも全員読める（もとにもどる）", async () => {
    const sql = await readFile(MIGRATION_URL, "utf8");
    const header = sql.slice(0, sql.indexOf("\ncreate or replace function"));
    const lines = header.split("\n");
    const start = lines.findIndex((l) => l.startsWith("--   create or replace function public.is_mentor()"));
    const end = lines.findIndex((l, i) => i > start && l.trim() === "--   $$;");
    const rollback = lines
      .slice(start, end + 1)
      .map((l) => l.replace(/^-- {0,2}/, ""))
      .join("\n");
    await t.reset();
    await t.db.exec(rollback);
    await t.asUser(M, { aal: "aal1" });
    expect(await visibleUserIds("submissions")).toEqual([A, B, M].sort());
  });
});
