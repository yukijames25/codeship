import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createTestDb, type TestDb } from "./harness";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const M = "00000000-0000-4000-8000-00000000000c";

const FILES = { "index.html": "<p>hi</p>" };

let t: TestDb;

async function addUser(id: string, displayName: string) {
  await t.reset();
  await t.db.query(
    "insert into auth.users(id, email, raw_user_meta_data) values ($1, $2, $3)",
    [id, `${id}@example.com`, { display_name: displayName }],
  );
}

async function insertProject(userId: string, name = "シフト管理") {
  await t.asService();
  const { rows } = await t.db.query<{ id: string }>(
    "insert into projects(user_id, name, files) values ($1, $2, $3) returning id",
    [userId, name, FILES],
  );
  return rows[0].id;
}

async function insertVersion(userId: string, projectId: string, note = "") {
  await t.asService();
  const { rows } = await t.db.query<{ id: string }>(
    "insert into project_versions(project_id, user_id, files, note) values ($1, $2, $3, $4) returning id",
    [projectId, userId, FILES, note],
  );
  return rows[0].id;
}

async function insertHint(userId: string, projectId: string | null) {
  await t.asService();
  const { rows } = await t.db.query<{ id: string }>(
    "insert into ai_conversations(user_id, project_id, kind) values ($1, $2, 'hint') returning id",
    [userId, projectId],
  );
  await t.db.query(
    `insert into ai_messages(conversation_id, user_id, role, body, rejected, model)
     values ($1, $2, 'user', '質問', false, null),
            ($1, $2, 'assistant', 'ヒント', false, 'test-model')`,
    [rows[0].id, userId],
  );
  return rows[0].id;
}

async function setTargetEndDate(userId: string, date: string | null) {
  await t.reset();
  await t.db.query("update profiles set target_end_date = $1 where id = $2", [date, userId]);
}

/** 日本時間の今日から n 日後（YYYY-MM-DD） */
function daysFromToday(n: number): string {
  const now = new Date(Date.now() + 9 * 60 * 60 * 1000 + n * 24 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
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

describe("projects", () => {
  test("学習者は自分のプロジェクトを作れて読める（既定は app_no 1・非公開）", async () => {
    await t.asUser(A);
    await t.db.query("insert into projects(user_id, name, files) values ($1, 'アプリ', $2)", [
      A,
      FILES,
    ]);
    const { rows } = await t.db.query(
      "select app_no, name, files, public_id, published_version_id from projects",
    );
    expect(rows).toEqual([
      { app_no: 1, name: "アプリ", files: FILES, public_id: null, published_version_id: null },
    ]);
  });

  test("学習者は他人のプロジェクトを読めない・他人の user_id で作れない", async () => {
    await insertProject(B);
    await t.asUser(A);
    const { rows } = await t.db.query("select * from projects");
    expect(rows).toHaveLength(0);
    await expect(
      t.db.query("insert into projects(user_id, files) values ($1, '{}')", [B]),
    ).rejects.toThrow(/row-level security/);
  });

  test("学習者は自分のプロジェクトの name・files・updated_at を更新できる", async () => {
    await insertProject(A);
    await t.asUser(A);
    const res = await t.db.query(
      "update projects set name = '新しい名前', files = $1, updated_at = now() where user_id = $2",
      [{ "index.html": "x" }, A],
    );
    expect(res.affectedRows).toBe(1);
  });

  test("学習者は他人のプロジェクトを更新できない（0行）", async () => {
    await insertProject(B);
    await t.asUser(A);
    const res = await t.db.query("update projects set name = 'x' where user_id = $1", [B]);
    expect(res.affectedRows).toBe(0);
  });

  test("学習者は自分のプロジェクトの public_id・published_version_id を書けない", async () => {
    const p = await insertProject(A);
    const v = await insertVersion(A, p);
    await t.asUser(A);
    await expect(
      t.db.query("update projects set public_id = 'AAAAAAAAAAAAAAAAAAAAAA'"),
    ).rejects.toThrow(/permission denied/);
    await expect(
      t.db.query("update projects set published_version_id = $1", [v]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      t.db.query(
        "insert into projects(user_id, app_no, files, public_id) values ($1, 2, '{}', 'AAAAAAAAAAAAAAAAAAAAAA')",
        [A],
      ),
    ).rejects.toThrow(/permission denied/);
  });

  test("学習者はプロジェクトを削除できない", async () => {
    await insertProject(A);
    await t.asUser(A);
    await expect(t.db.query("delete from projects")).rejects.toThrow(/permission denied/);
  });

  test("(user_id, app_no) は一意", async () => {
    await insertProject(A);
    await t.asUser(A);
    await expect(
      t.db.query("insert into projects(user_id, files) values ($1, '{}')", [A]),
    ).rejects.toMatchObject({ code: "23505" });
  });

  test("name は100字まで・files はオブジェクトだけ", async () => {
    await t.asUser(A);
    await expect(
      t.db.query("insert into projects(user_id, name, files) values ($1, $2, '{}')", [
        A,
        "あ".repeat(101),
      ]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      t.db.query("insert into projects(user_id, files) values ($1, '[]')", [A]),
    ).rejects.toThrow(/check constraint/);
    await t.db.query("insert into projects(user_id, name, files) values ($1, $2, '{}')", [
      A,
      "あ".repeat(100),
    ]);
  });

  test("service role は公開でき、public_id は一意で 22 文字の base64url だけ", async () => {
    const a = await insertProject(A);
    const b = await insertProject(B);
    const v = await insertVersion(A, a);
    await t.asService();
    await t.db.query("update projects set public_id = $1, published_version_id = $2 where id = $3", [
      "abcdefghij_KLMNOPQR-12",
      v,
      a,
    ]);
    await expect(
      t.db.query("update projects set public_id = $1 where id = $2", ["abcdefghij_KLMNOPQR-12", b]),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      t.db.query("update projects set public_id = $1 where id = $2", ["short", b]),
    ).rejects.toThrow(/check constraint/);
  });

  test("published_version_id は同じプロジェクトの版だけ", async () => {
    const a = await insertProject(A);
    const b = await insertProject(B);
    const vb = await insertVersion(B, b);
    await t.asService();
    await expect(
      t.db.query("update projects set published_version_id = $1 where id = $2", [vb, a]),
    ).rejects.toThrow(/foreign key/);
  });

  test("公開中のプロジェクトも、profiles を消すと版ごと消える", async () => {
    const a = await insertProject(A);
    const v = await insertVersion(A, a);
    await t.asService();
    await t.db.query("update projects set published_version_id = $1 where id = $2", [v, a]);
    await t.reset();
    await t.db.query("delete from profiles where id = $1", [A]);
    const p = await t.db.query("select id from projects");
    const pv = await t.db.query("select id from project_versions");
    expect(p.rows).toHaveLength(0);
    expect(pv.rows).toHaveLength(0);
  });
});

describe("project_versions", () => {
  test("学習者は自分のプロジェクトの版を作れて読める", async () => {
    const p = await insertProject(A);
    await t.asUser(A);
    await t.db.query(
      "insert into project_versions(project_id, user_id, files, note) values ($1, $2, $3, 'はじめて')",
      [p, A, FILES],
    );
    const { rows } = await t.db.query("select files, note from project_versions");
    expect(rows).toEqual([{ files: FILES, note: "はじめて" }]);
  });

  test("学習者は他人の版を読めない", async () => {
    const b = await insertProject(B);
    await insertVersion(B, b);
    await t.asUser(A);
    const { rows } = await t.db.query("select * from project_versions");
    expect(rows).toHaveLength(0);
  });

  test("学習者は他人の project_id で版を作れない（user_id が自分でも）", async () => {
    const b = await insertProject(B);
    await t.asUser(A);
    await expect(
      t.db.query(
        "insert into project_versions(project_id, user_id, files) values ($1, $2, '{}')",
        [b, A],
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      t.db.query(
        "insert into project_versions(project_id, user_id, files) values ($1, $2, '{}')",
        [b, B],
      ),
    ).rejects.toThrow(/row-level security/);
  });

  test("学習者は版を更新・削除できない・id や created_at を決められない", async () => {
    const p = await insertProject(A);
    await insertVersion(A, p);
    await t.asUser(A);
    await expect(t.db.query("update project_versions set note = 'x'")).rejects.toThrow(
      /permission denied/,
    );
    await expect(t.db.query("delete from project_versions")).rejects.toThrow(/permission denied/);
    await expect(
      t.db.query(
        "insert into project_versions(id, project_id, user_id, files) values (gen_random_uuid(), $1, $2, '{}')",
        [p, A],
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      t.db.query(
        "insert into project_versions(project_id, user_id, files, created_at) values ($1, $2, '{}', '2000-01-01')",
        [p, A],
      ),
    ).rejects.toThrow(/permission denied/);
  });

  test("note は200字まで", async () => {
    const p = await insertProject(A);
    await t.asUser(A);
    await expect(
      t.db.query(
        "insert into project_versions(project_id, user_id, files, note) values ($1, $2, '{}', $3)",
        [p, A, "あ".repeat(201)],
      ),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("ai_conversations / ai_messages", () => {
  test("学習者は自分の相談だけ読め、他人の相談は読めない", async () => {
    const a = await insertProject(A);
    const b = await insertProject(B);
    await insertHint(A, a);
    await insertHint(B, b);
    await t.asUser(A);
    const convs = await t.db.query<{ user_id: string }>("select user_id from ai_conversations");
    expect(convs.rows).toEqual([{ user_id: A }]);
    const msgs = await t.db.query<{ user_id: string }>("select distinct user_id from ai_messages");
    expect(msgs.rows).toEqual([{ user_id: A }]);
  });

  test("学習者は相談のログを書けない（書くのは service role）", async () => {
    const conv = await insertHint(A, null);
    await t.asUser(A);
    await expect(
      t.db.query("insert into ai_conversations(user_id, kind) values ($1, 'hint')", [A]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      t.db.query(
        "insert into ai_messages(conversation_id, user_id, role, body) values ($1, $2, 'user', 'x')",
        [conv, A],
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(t.db.query("update ai_messages set rejected = true")).rejects.toThrow(
      /permission denied/,
    );
    await expect(t.db.query("delete from ai_messages")).rejects.toThrow(/permission denied/);
  });

  test("kind・role・本文の長さの制約", async () => {
    const conv = await insertHint(A, null);
    await t.asService();
    await expect(
      t.db.query("insert into ai_conversations(user_id, kind) values ($1, 'review')", [A]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      t.db.query(
        "insert into ai_messages(conversation_id, user_id, role, body) values ($1, $2, 'system', 'x')",
        [conv, A],
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      t.db.query(
        "insert into ai_messages(conversation_id, user_id, role, body) values ($1, $2, 'user', $3)",
        [conv, A, "あ".repeat(20001)],
      ),
    ).rejects.toThrow(/check constraint/);
    const { rows } = await t.db.query<{ rejected: boolean; model: string | null }>(
      `insert into ai_messages(conversation_id, user_id, role, body)
       values ($1, $2, 'assistant', $3) returning rejected, model`,
      [conv, A, "あ".repeat(20000)],
    );
    expect(rows).toEqual([{ rejected: false, model: null }]);
  });
});

describe("メンター", () => {
  test("メンターは全員のプロジェクト・版・相談・延長の履歴を読める", async () => {
    const a = await insertProject(A);
    const b = await insertProject(B);
    await insertVersion(A, a);
    await insertVersion(B, b);
    await insertHint(A, a);
    await insertHint(B, b);
    await t.asService();
    await t.db.query(
      "insert into target_date_changes(user_id, old_date, new_date) values ($1, null, '2030-01-01'), ($2, null, '2030-01-01')",
      [A, B],
    );
    await t.asUser(M);
    expect((await t.db.query("select id from projects")).rows).toHaveLength(2);
    expect((await t.db.query("select id from project_versions")).rows).toHaveLength(2);
    expect((await t.db.query("select id from ai_conversations")).rows).toHaveLength(2);
    expect((await t.db.query("select id from ai_messages")).rows).toHaveLength(4);
    expect((await t.db.query("select id from target_date_changes")).rows).toHaveLength(2);
  });

  test("メンターも他人のプロジェクトを書き換えられない", async () => {
    await insertProject(A);
    await t.asUser(M);
    const res = await t.db.query("update projects set name = 'x' where user_id = $1", [A]);
    expect(res.affectedRows).toBe(0);
  });
});

describe("extend_target_date", () => {
  test("今の終了日より後なら更新し、履歴が1行増える", async () => {
    const old = daysFromToday(10);
    const next = daysFromToday(20);
    await setTargetEndDate(A, old);
    await t.asUser(A);
    await t.db.query("select public.extend_target_date($1, $2)", [next, "体調をくずしたため"]);
    const { rows } = await t.db.query<{ d: string }>(
      "select target_end_date::text as d from profiles where id = $1",
      [A],
    );
    expect(rows).toEqual([{ d: next }]);
    const hist = await t.db.query(
      "select user_id, old_date::text as old_date, new_date::text as new_date, reason from target_date_changes",
    );
    expect(hist.rows).toEqual([
      { user_id: A, old_date: old, new_date: next, reason: "体調をくずしたため" },
    ]);
  });

  test("今の終了日以前・過去の日付は断り、何も変えない", async () => {
    const old = daysFromToday(10);
    await setTargetEndDate(A, old);
    await t.asUser(A);
    for (const d of [old, daysFromToday(5), daysFromToday(-1)]) {
      await expect(t.db.query("select public.extend_target_date($1, '')", [d])).rejects.toThrow();
    }
    const { rows } = await t.db.query<{ d: string }>(
      "select target_end_date::text as d from profiles where id = $1",
      [A],
    );
    expect(rows).toEqual([{ d: old }]);
    expect((await t.db.query("select id from target_date_changes")).rows).toHaveLength(0);
  });

  test("終了日が過ぎていても、今日より前の日付には延ばせない", async () => {
    await setTargetEndDate(A, daysFromToday(-10));
    await t.asUser(A);
    await expect(
      t.db.query("select public.extend_target_date($1, '')", [daysFromToday(-5)]),
    ).rejects.toThrow();
    await t.db.query("select public.extend_target_date($1, '')", [daysFromToday(3)]);
    expect((await t.db.query("select id from target_date_changes")).rows).toHaveLength(1);
  });

  test("終了日が未設定なら、未来の日付を入れられる（old_date は null）", async () => {
    await setTargetEndDate(A, null);
    await t.asUser(A);
    await t.db.query("select public.extend_target_date($1, '')", [daysFromToday(30)]);
    const { rows } = await t.db.query<{ old_date: string | null }>(
      "select old_date from target_date_changes",
    );
    expect(rows).toEqual([{ old_date: null }]);
  });

  test("理由は500字まで", async () => {
    await setTargetEndDate(A, daysFromToday(10));
    await t.asUser(A);
    await expect(
      t.db.query("select public.extend_target_date($1, $2)", [daysFromToday(20), "あ".repeat(501)]),
    ).rejects.toThrow();
    expect((await t.db.query("select id from target_date_changes")).rows).toHaveLength(0);
  });

  test("自分の終了日だけが変わる", async () => {
    await setTargetEndDate(A, daysFromToday(10));
    await setTargetEndDate(B, daysFromToday(10));
    await t.asUser(A);
    await t.db.query("select public.extend_target_date($1, '')", [daysFromToday(20)]);
    await t.reset();
    const { rows } = await t.db.query<{ d: string }>(
      "select target_end_date::text as d from profiles where id = $1",
      [B],
    );
    expect(rows).toEqual([{ d: daysFromToday(10) }]);
  });

  test("学習者は target_date_changes に直接書けない・他人の履歴は読めない", async () => {
    await t.asService();
    await t.db.query(
      "insert into target_date_changes(user_id, new_date) values ($1, '2030-01-01')",
      [B],
    );
    await t.asUser(A);
    await expect(
      t.db.query("insert into target_date_changes(user_id, new_date) values ($1, '2030-01-01')", [A]),
    ).rejects.toThrow(/permission denied/);
    expect((await t.db.query("select id from target_date_changes")).rows).toHaveLength(0);
  });

  test("匿名は extend_target_date を呼べない", async () => {
    await t.asAnon();
    await expect(
      t.db.query("select public.extend_target_date($1, '')", [daysFromToday(30)]),
    ).rejects.toThrow(/permission denied for function extend_target_date/);
  });
});

describe("enter_development（R4 で作り直し）", () => {
  test("development_started_at が入り、2回目では変わらない", async () => {
    await t.asUser(A);
    await t.db.query("select public.enter_development()");
    const first = await t.db.query<{ s: string | null; phase: string }>(
      "select development_started_at::text as s, phase from profiles where id = $1",
      [A],
    );
    expect(first.rows[0].phase).toBe("development");
    expect(first.rows[0].s).not.toBeNull();
    await t.reset();
    await t.db.query(
      "update profiles set development_started_at = '2026-01-01T00:00:00Z' where id = $1",
      [A],
    );
    await t.asUser(A);
    await t.db.query("select public.enter_development()");
    const second = await t.db.query<{ s: string }>(
      "select to_json(development_started_at) #>> '{}' as s from profiles where id = $1",
      [A],
    );
    expect(second.rows).toEqual([{ s: "2026-01-01T00:00:00+00:00" }]);
  });

  test("他人の development_started_at は変わらない", async () => {
    await t.asUser(A);
    await t.db.query("select public.enter_development()");
    await t.reset();
    const { rows } = await t.db.query("select development_started_at from profiles where id = $1", [
      B,
    ]);
    expect(rows).toEqual([{ development_started_at: null }]);
  });

  test("学習者は development_started_at を直接書けない", async () => {
    await t.asUser(A);
    await expect(
      t.db.query("update profiles set development_started_at = now() where id = $1", [A]),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("phase_artifacts（R4 の変更）", () => {
  test("retro を insert でき、retro のレビューも作れる", async () => {
    await t.asUser(A);
    await t.db.query(
      "insert into phase_artifacts(user_id, phase, body) values ($1, 'retro', '振り返り')",
      [A],
    );
    await t.asService();
    const { rows } = await t.db.query<{ id: string }>(
      "select id from phase_artifacts where phase = 'retro'",
    );
    await t.db.query(
      "insert into artifact_reviews(user_id, artifact_id, phase, status) values ($1, $2, 'retro', 'unavailable')",
      [A, rows[0].id],
    );
  });

  test("insert で id・created_at を指定すると権限エラー", async () => {
    await t.asUser(A);
    await expect(
      t.db.query(
        "insert into phase_artifacts(id, user_id, phase, body) values (gen_random_uuid(), $1, 'plan', 'x')",
        [A],
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      t.db.query(
        "insert into phase_artifacts(user_id, phase, body, created_at) values ($1, 'plan', 'x', '2000-01-01')",
        [A],
      ),
    ).rejects.toThrow(/permission denied/);
  });

  test("insert ... returning id はできる（列を指定しない insert は今まで通り）", async () => {
    await t.asUser(A);
    const { rows } = await t.db.query<{ id: string }>(
      "insert into phase_artifacts(user_id, app_no, phase, body) values ($1, 1, 'plan', 'x') returning id",
      [A],
    );
    expect(rows).toHaveLength(1);
  });
});

describe("migration の埋め戻し（R3 まで流した DB に R4 を流す）", () => {
  test("もう開発期の行は、最初の成果物の日時か、なければ now() で埋まる", async () => {
    await t.db.close();
    t = await createTestDb({ withoutR4: true });
    await addUser(A, "Aさん");
    await addUser(B, "Bさん");
    await addUser(M, "メンター");
    await t.reset();
    await t.db.query("update profiles set phase = 'development' where id in ($1, $2)", [A, B]);
    await t.db.query(
      `insert into phase_artifacts(user_id, phase, body, created_at)
       values ($1, 'design', 'y', '2026-12-11T01:00:00Z'), ($1, 'plan', 'x', '2026-12-10T01:00:00Z')`,
      [A],
    );
    await t.applyR4();
    await t.reset();
    const { rows } = await t.db.query<{ id: string; s: string | null; recent: boolean | null }>(
      `select id, to_json(development_started_at) #>> '{}' as s,
              development_started_at > now() - interval '1 minute' as recent
       from profiles where id in ($1, $2, $3) order by id`,
      [A, B, M],
    );
    expect(rows[0]).toMatchObject({ id: A, s: "2026-12-10T01:00:00+00:00" });
    expect(rows[1]).toMatchObject({ id: B, recent: true });
    expect(rows[2]).toMatchObject({ id: M, s: null });
  });
});

describe("関数の実行権限（R4）", () => {
  test("匿名は enter_development を呼べない（作り直しても権限は変わらない）", async () => {
    await t.asAnon();
    await expect(t.db.query("select public.enter_development()")).rejects.toThrow(
      /permission denied for function enter_development/,
    );
  });
});
