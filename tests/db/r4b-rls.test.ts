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

/** 質問 1 件・弾いた応答 1 件・ヒント 1 件の会話を作る */
async function insertHintWithRejected(userId: string) {
  await t.asService();
  const { rows } = await t.db.query<{ id: string }>(
    "insert into ai_conversations(user_id, kind) values ($1, 'hint') returning id",
    [userId],
  );
  await t.db.query(
    `insert into ai_messages(conversation_id, user_id, role, body, rejected, model)
     values ($1, $2, 'user', '全部書いて', false, null),
            ($1, $2, 'assistant', '<p>完成形</p>', true, 'test-model'),
            ($1, $2, 'assistant', 'ヒント', false, 'test-model')`,
    [rows[0].id, userId],
  );
  return rows[0].id;
}

async function selectPolicies() {
  await t.reset();
  const { rows } = await t.db.query<{ policyname: string }>(
    "select policyname from pg_policies where schemaname = 'public' and tablename = 'ai_messages' and cmd = 'SELECT'",
  );
  return rows.map((r) => r.policyname);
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

describe("ai_messages: 弾いた応答（R4b）", () => {
  test("学習者は自分の弾いていない行だけ読め、弾いた応答は読めない", async () => {
    await insertHintWithRejected(A);
    await insertHintWithRejected(B);
    await t.asUser(A);
    const { rows } = await t.db.query<{ user_id: string; body: string; rejected: boolean }>(
      "select user_id, body, rejected from ai_messages order by created_at, body",
    );
    expect(rows.every((r) => r.user_id === A && r.rejected === false)).toBe(true);
    expect(rows.map((r) => r.body).sort()).toEqual(["ヒント", "全部書いて"]);
    expect((await t.db.query("select id from ai_messages where rejected")).rows).toEqual([]);
  });

  test("メンターは弾いた応答も含めて全員の行を読める", async () => {
    await insertHintWithRejected(A);
    await insertHintWithRejected(B);
    await t.asUser(M);
    expect((await t.db.query("select id from ai_messages")).rows).toHaveLength(6);
    expect((await t.db.query("select id from ai_messages where rejected")).rows).toHaveLength(2);
  });

  test("今日の質問の数（role = 'user'）は変わらず数えられる", async () => {
    await insertHintWithRejected(A);
    await t.asUser(A);
    const { rows } = await t.db.query<{ n: number }>(
      "select count(*)::int as n from ai_messages where user_id = $1 and role = 'user'",
      [A],
    );
    expect(rows).toEqual([{ n: 1 }]);
  });

  test("もう一度流しても同じ（select のポリシーは 1 つだけ）", async () => {
    expect(await selectPolicies()).toEqual(["ai_messages: 自分の弾いていない行かメンター"]);
    await t.applyR4b();
    await t.applyR4b();
    expect(await selectPolicies()).toEqual(["ai_messages: 自分の弾いていない行かメンター"]);
    await insertHintWithRejected(A);
    await t.asUser(A);
    expect((await t.db.query("select id from ai_messages")).rows).toHaveLength(2);
  });

  test("R3 のデータの上に R4 → R4b の順で流せる", async () => {
    await t.db.close();
    t = await createTestDb({ withoutR4: true });
    await t.applyR4();
    expect(await selectPolicies()).toEqual(["ai_messages: 自分の弾いていない行かメンター"]);
  });
});
