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

async function insertArtifact(userId: string, phase = "plan", body = "本文") {
  await t.asService();
  const { rows } = await t.db.query<{ id: string }>(
    "insert into phase_artifacts(user_id, phase, body) values ($1, $2, $3) returning id",
    [userId, phase, body],
  );
  return rows[0].id;
}

async function insertReview(userId: string, artifactId: string) {
  await t.asService();
  await t.db.query(
    `insert into artifact_reviews(user_id, artifact_id, phase, status, result, model)
     values ($1, $2, 'plan', 'ok', '{"comments":[]}', 'test-model')`,
    [userId, artifactId],
  );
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

describe("phase_artifacts", () => {
  test("学習者は自分の成果物を作れて読める", async () => {
    await t.asUser(A);
    await t.db.query(
      "insert into phase_artifacts(user_id, phase, body) values ($1, 'plan', '企画です')",
      [A],
    );
    const { rows } = await t.db.query<{ body: string; app_no: number }>(
      "select body, app_no from phase_artifacts",
    );
    expect(rows).toEqual([{ body: "企画です", app_no: 1 }]);
  });

  test("学習者は他人の成果物を読めない・他人の user_id で作れない", async () => {
    await insertArtifact(B);
    await t.asUser(A);
    const { rows } = await t.db.query("select * from phase_artifacts where user_id = $1", [B]);
    expect(rows).toHaveLength(0);
    await expect(
      t.db.query("insert into phase_artifacts(user_id, phase, body) values ($1, 'plan', 'x')", [B]),
    ).rejects.toThrow(/row-level security/);
  });

  test("学習者は成果物を更新・削除できない", async () => {
    await insertArtifact(A);
    await t.asUser(A);
    await expect(t.db.query("update phase_artifacts set body = 'x'")).rejects.toThrow(
      /permission denied/,
    );
    await expect(t.db.query("delete from phase_artifacts")).rejects.toThrow(/permission denied/);
  });

  test("phase の値は4つだけ", async () => {
    await t.asUser(A);
    await expect(
      t.db.query("insert into phase_artifacts(user_id, phase, body) values ($1, 'build', 'x')", [A]),
    ).rejects.toThrow(/check constraint/);
    for (const phase of ["plan", "requirements", "design", "tasks"]) {
      await t.db.query("insert into phase_artifacts(user_id, phase, body) values ($1, $2, 'x')", [
        A,
        phase,
      ]);
    }
  });

  test("本文は50,000字まで", async () => {
    await t.asUser(A);
    await t.db.query("insert into phase_artifacts(user_id, phase, body) values ($1, 'plan', $2)", [
      A,
      "あ".repeat(50000),
    ]);
    await expect(
      t.db.query("insert into phase_artifacts(user_id, phase, body) values ($1, 'plan', $2)", [
        A,
        "あ".repeat(50001),
      ]),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("artifact_reviews", () => {
  test("メンターは全員の成果物とレビューを読める", async () => {
    const a = await insertArtifact(A);
    const b = await insertArtifact(B);
    await insertReview(A, a);
    await insertReview(B, b);
    await t.asUser(M);
    const arts = await t.db.query("select id from phase_artifacts");
    const revs = await t.db.query("select id from artifact_reviews");
    expect(arts.rows).toHaveLength(2);
    expect(revs.rows).toHaveLength(2);
  });

  test("学習者はレビューを作れない・読めるのは自分の分だけ", async () => {
    const a = await insertArtifact(A);
    const b = await insertArtifact(B);
    await t.asUser(A);
    await expect(
      t.db.query(
        "insert into artifact_reviews(user_id, artifact_id, phase, status) values ($1, $2, 'plan', 'unavailable')",
        [A, a],
      ),
    ).rejects.toThrow(/permission denied/);
    await insertReview(A, a);
    await insertReview(B, b);
    await t.asUser(A);
    const { rows } = await t.db.query<{ user_id: string }>("select user_id from artifact_reviews");
    expect(rows).toEqual([{ user_id: A }]);
  });

  test("status は ok か unavailable だけ", async () => {
    const a = await insertArtifact(A);
    await t.asService();
    await expect(
      t.db.query(
        "insert into artifact_reviews(user_id, artifact_id, phase, status) values ($1, $2, 'plan', 'bad')",
        [A, a],
      ),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("enter_development", () => {
  test("自分の phase だけを development にする", async () => {
    await t.asUser(A);
    await t.db.query("select public.enter_development()");
    await t.reset();
    const { rows } = await t.db.query<{ id: string; phase: string }>(
      "select id, phase from profiles where id in ($1, $2) order by id",
      [A, B],
    );
    expect(rows).toEqual([
      { id: A, phase: "development" },
      { id: B, phase: "basics" },
    ]);
  });

  test("匿名は enter_development を呼べない", async () => {
    await t.asAnon();
    await expect(t.db.query("select public.enter_development()")).rejects.toThrow(
      /permission denied for function enter_development/,
    );
  });
});
