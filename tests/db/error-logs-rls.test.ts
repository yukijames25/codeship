import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createTestDb, type TestDb } from "./harness";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const M = "00000000-0000-4000-8000-00000000000c";

let t: TestDb;

async function addUser(id: string, displayName: string) {
  await t.reset();
  await t.db.query(
    "insert into auth.users(id, email, raw_user_meta_data) values ($1, $2, $3)",
    [id, `${id}@example.com`, { display_name: displayName }],
  );
}

async function insertAsService(userId: string | null, kind = "hint", detail = "rate_limited") {
  await t.asService();
  await t.db.query("insert into error_logs(user_id, kind, detail) values ($1, $2, $3)", [userId, kind, detail]);
}

async function policies() {
  await t.reset();
  const { rows } = await t.db.query<{ policyname: string; cmd: string }>(
    "select policyname, cmd from pg_policies where schemaname = 'public' and tablename = 'error_logs' order by policyname",
  );
  return rows;
}

beforeEach(async () => {
  t = await createTestDb();
  await addUser(A, "Aさん");
  await addUser(B, "Bさん");
  await addUser(M, "メンター");
  await t.db.query("update profiles set role = 'mentor' where id = $1", [M]);
});

afterEach(async () => {
  await t?.db.close();
});

describe("error_logs（エラーの記録）", () => {
  test("service role は書ける（user_id が null の行も）", async () => {
    await insertAsService(A);
    await insertAsService(null, "submission", "Error: boom");
    const { rows } = await t.db.query("select id from error_logs");
    expect(rows).toHaveLength(2);
  });

  test("メンターは全員の行を読める", async () => {
    await insertAsService(A);
    await insertAsService(B, "review", "timeout");
    await t.asUser(M);
    const { rows } = await t.db.query<{ kind: string }>("select kind from error_logs order by kind");
    expect(rows.map((r) => r.kind)).toEqual(["hint", "review"]);
  });

  test("学習者は自分の行も読めない", async () => {
    await insertAsService(A);
    await t.asUser(A);
    expect((await t.db.query("select id from error_logs")).rows).toEqual([]);
  });

  test("学習者・メンターは書けない・消せない・変えられない", async () => {
    await insertAsService(A);
    for (const who of [A, M]) {
      await t.asUser(who);
      await expect(
        t.db.query("insert into error_logs(user_id, kind, detail) values ($1, 'hint', 'x')", [who]),
      ).rejects.toThrow();
      await expect(t.db.query("update error_logs set detail = 'x'")).rejects.toThrow();
      await expect(t.db.query("delete from error_logs")).rejects.toThrow();
    }
    await t.reset();
    expect((await t.db.query("select id from error_logs")).rows).toHaveLength(1);
  });

  test("未ログイン（anon）は読めない", async () => {
    await insertAsService(A);
    await t.asAnon();
    await expect(t.db.query("select id from error_logs")).rejects.toThrow();
  });

  test("detail は 500 文字まで、kind は決めた種類だけ", async () => {
    await t.asService();
    await expect(
      t.db.query("insert into error_logs(user_id, kind, detail) values ($1, 'hint', $2)", [A, "あ".repeat(501)]),
    ).rejects.toThrow();
    await expect(
      t.db.query("insert into error_logs(user_id, kind, detail) values ($1, 'other', 'x')", [A]),
    ).rejects.toThrow();
    await t.db.query("insert into error_logs(user_id, kind, detail) values ($1, 'hint', $2)", [A, "あ".repeat(500)]);
  });

  test("学習者を消すと記録も消える", async () => {
    await insertAsService(A);
    await t.reset();
    await t.db.query("delete from auth.users where id = $1", [A]);
    expect((await t.db.query("select id from error_logs")).rows).toEqual([]);
  });

  test("もう一度流しても同じ（データも残る）", async () => {
    await insertAsService(A);
    await t.applyErrorLogs();
    await t.applyErrorLogs();
    expect(await policies()).toEqual([{ policyname: "error_logs: メンターだけが読める", cmd: "SELECT" }]);
    expect((await t.db.query("select id from error_logs")).rows).toHaveLength(1);
  });

  test("流す前はテーブルが無い（アプリはこの状態でも動く必要がある）", async () => {
    await t.db.close();
    t = await createTestDb({ withoutErrorLogs: true });
    await expect(t.db.query("select id from error_logs")).rejects.toThrow();
    await t.applyErrorLogs();
    expect(await policies()).toHaveLength(1);
  });
});
