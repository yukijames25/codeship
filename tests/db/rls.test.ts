import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createTestDb, type TestDb } from "./harness";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const M = "00000000-0000-4000-8000-00000000000c";

const TABLES = [
  "profiles",
  "drafts",
  "submissions",
  "stumbles",
  "phase_artifacts",
  "artifact_reviews",
  "projects",
  "project_versions",
  "ai_conversations",
  "ai_messages",
  "target_date_changes",
  "error_logs",
] as const;

let t: TestDb;

async function addUser(id: string, displayName?: string) {
  await t.reset();
  await t.db.query(
    "insert into auth.users(id, email, raw_user_meta_data) values ($1, $2, $3)",
    [id, `${id}@example.com`, displayName === undefined ? {} : { display_name: displayName }],
  );
}

async function insertSubmission(userId: string, score = 80) {
  await t.asService();
  const { rows } = await t.db.query<{ id: string }>(
    `insert into submissions(user_id, assignment_id, content_version, run_result, judgments, score, max_score, status)
     values ($1, 'html-01', 'v1', '{}', '[]', $2, 100, 'graded') returning id`,
    [userId, score],
  );
  return rows[0].id;
}

async function insertDraft(userId: string) {
  await t.asService();
  await t.db.query(
    "insert into drafts(user_id, assignment_id, html) values ($1, 'html-01', '<p>hi</p>')",
    [userId],
  );
}

async function insertStumble(userId: string, title = "つまずき") {
  await t.asService();
  const { rows } = await t.db.query<{ id: string }>(
    "insert into stumbles(user_id, occurred_on, title) values ($1, '2026-12-03', $2) returning id",
    [userId, title],
  );
  return rows[0].id;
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

describe("profiles", () => {
  test("auth.users に入れると profiles ができる（既定は learner）", async () => {
    const { rows } = await t.db.query<{
      display_name: string;
      role: string;
      purpose: string;
      phase: string;
    }>("select display_name, role, purpose, phase from profiles where id = $1", [A]);
    expect(rows).toEqual([
      { display_name: "Aさん", role: "learner", purpose: "other", phase: "basics" },
    ]);
  });

  test("表示名がないユーザーは空文字の表示名になる", async () => {
    const X = "00000000-0000-4000-8000-0000000000ff";
    await addUser(X);
    const { rows } = await t.db.query<{ display_name: string }>(
      "select display_name from profiles where id = $1",
      [X],
    );
    expect(rows).toEqual([{ display_name: "" }]);
  });

  test("学習者は自分の profile だけ読める", async () => {
    await t.asUser(A);
    const { rows } = await t.db.query<{ id: string }>("select id from profiles");
    expect(rows.map((r) => r.id)).toEqual([A]);
  });

  test("学習者は自分の表示名を変えられる", async () => {
    await t.asUser(A);
    await t.db.query("update profiles set display_name = '新しい名前' where id = $1", [A]);
    const { rows } = await t.db.query<{ display_name: string }>(
      "select display_name from profiles where id = $1",
      [A],
    );
    expect(rows).toEqual([{ display_name: "新しい名前" }]);
  });

  test("学習者は他人の表示名を変えられない", async () => {
    await t.asUser(A);
    const res = await t.db.query("update profiles set display_name = 'x' where id = $1", [B]);
    expect(res.affectedRows).toBe(0);
    await t.reset();
    const { rows } = await t.db.query<{ display_name: string }>(
      "select display_name from profiles where id = $1",
      [B],
    );
    expect(rows).toEqual([{ display_name: "Bさん" }]);
  });

  test("学習者は自分の role を mentor に変えられない", async () => {
    await t.asUser(A);
    await expect(
      t.db.query("update profiles set role = 'mentor' where id = $1", [A]),
    ).rejects.toThrow(/permission denied/);
  });

  test.each([
    ["purpose", "'job_hunting'"],
    ["start_date", "'2026-01-01'"],
    ["target_end_date", "'2027-01-01'"],
    ["phase", "'development'"],
  ])("学習者は自分の %s を変えられない", async (column, value) => {
    await t.asUser(A);
    await expect(
      t.db.query(`update profiles set ${column} = ${value} where id = $1`, [A]),
    ).rejects.toThrow(/permission denied/);
  });

  test("user_metadata に role があっても learner になり、表示名だけ使われる", async () => {
    const X = "00000000-0000-4000-8000-0000000000fe";
    await t.reset();
    await t.db.query(
      "insert into auth.users(id, email, raw_user_meta_data) values ($1, 'x@example.com', $2)",
      [X, { role: "mentor", display_name: "X" }],
    );
    const { rows } = await t.db.query<{ role: string; display_name: string }>(
      "select role, display_name from profiles where id = $1",
      [X],
    );
    expect(rows).toEqual([{ role: "learner", display_name: "X" }]);
  });

  test("学習者は profiles に upsert できない", async () => {
    await t.asUser(A);
    await expect(
      t.db.query(
        `insert into profiles(id, role) values ($1, 'mentor')
         on conflict (id) do update set role = excluded.role`,
        [A],
      ),
    ).rejects.toThrow(/permission denied/);
  });

  test("学習者は自分の profile の id を変えられない", async () => {
    await t.asUser(A);
    await expect(
      t.db.query("update profiles set id = $1 where id = $2", [
        "00000000-0000-4000-8000-0000000000ee",
        A,
      ]),
    ).rejects.toThrow(/permission denied/);
  });

  test("学習者は profiles を insert / delete できない", async () => {
    await t.asUser(A);
    await expect(
      t.db.query("insert into profiles(id) values ($1)", [
        "00000000-0000-4000-8000-0000000000ee",
      ]),
    ).rejects.toThrow(/permission denied/);
    await expect(t.db.query("delete from profiles where id = $1", [A])).rejects.toThrow(
      /permission denied/,
    );
  });

  test("メンターは全員の profile を読める", async () => {
    await t.asUser(M);
    const { rows } = await t.db.query<{ id: string }>("select id from profiles order by id");
    expect(rows.map((r) => r.id)).toEqual([A, B, M]);
  });

  test("メンターも他人の profile は変えられない", async () => {
    await t.asUser(M);
    const res = await t.db.query("update profiles set display_name = 'x' where id = $1", [A]);
    expect(res.affectedRows).toBe(0);
  });
});

describe("submissions", () => {
  test("学習者は他人の submissions を読めない", async () => {
    await insertSubmission(A);
    await insertSubmission(B);
    await t.asUser(A);
    const { rows } = await t.db.query<{ user_id: string }>("select user_id from submissions");
    expect(rows.map((r) => r.user_id)).toEqual([A]);
  });

  test("学習者は submissions に insert できない（点数の偽造防止）", async () => {
    await t.asUser(A);
    await expect(
      t.db.query(
        `insert into submissions(user_id, assignment_id, content_version, run_result, judgments, score, max_score, status)
         values ($1,'x','v','{}','[]',100,100,'graded')`,
        [A],
      ),
    ).rejects.toThrow(/permission denied/);
  });

  test("学習者は自分の score を update できない", async () => {
    const id = await insertSubmission(A, 10);
    await t.asUser(A);
    await expect(
      t.db.query("update submissions set score = 100 where id = $1", [id]),
    ).rejects.toThrow(/permission denied/);
    await t.reset();
    const { rows } = await t.db.query<{ score: number }>(
      "select score from submissions where id = $1",
      [id],
    );
    expect(rows).toEqual([{ score: 10 }]);
  });

  test("学習者は自分の judgments を update できない（考察の判定の偽造防止）", async () => {
    const id = await insertSubmission(A, 10);
    await t.asUser(A);
    const forged = JSON.stringify([{ criterionId: "reflection", status: "ok", by: "ai", aiRev: 9 }]);
    await expect(
      t.db.query("update submissions set judgments = $1::jsonb, status = 'graded' where id = $2", [forged, id]),
    ).rejects.toThrow(/permission denied/);
    await t.reset();
    const { rows } = await t.db.query<{ judgments: unknown; status: string }>(
      "select judgments, status from submissions where id = $1",
      [id],
    );
    expect(rows).toEqual([{ judgments: [], status: "graded" }]);
  });

  test("学習者は submissions を delete / truncate できない", async () => {
    const id = await insertSubmission(A);
    await t.asUser(A);
    await expect(t.db.query("delete from submissions where id = $1", [id])).rejects.toThrow(
      /permission denied/,
    );
    await expect(t.db.exec("truncate submissions")).rejects.toThrow(/permission denied/);
  });

  test("service_role は submissions に insert できる", async () => {
    await insertSubmission(A, 70);
    await t.reset();
    const { rows } = await t.db.query<{ score: number; max_score: number }>(
      "select score, max_score from submissions where user_id = $1",
      [A],
    );
    expect(rows).toEqual([{ score: 70, max_score: 100 }]);
  });

  test("メンターも submissions に insert / update できない", async () => {
    const id = await insertSubmission(A, 10);
    await t.asUser(M);
    await expect(
      t.db.query("update submissions set score = 100 where id = $1", [id]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      t.db.query(
        `insert into submissions(user_id, assignment_id, content_version, run_result, judgments, score, max_score, status)
         values ($1,'x','v','{}','[]',100,100,'graded')`,
        [A],
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("メンター", () => {
  test("メンターは全員の submissions・stumbles・drafts を読める", async () => {
    for (const u of [A, B]) {
      await insertSubmission(u);
      await insertStumble(u);
      await insertDraft(u);
    }
    await t.asUser(M);
    for (const table of ["submissions", "stumbles", "drafts"]) {
      const { rows } = await t.db.query<{ user_id: string }>(
        `select user_id from ${table} order by user_id`,
      );
      expect(rows.map((r) => r.user_id)).toEqual([A, B]);
    }
  });

  test("メンターは他人の stumbles・drafts を変更・削除できない", async () => {
    const sid = await insertStumble(A);
    await insertDraft(A);
    await t.asUser(M);
    expect(
      (await t.db.query("update stumbles set title = 'x' where id = $1", [sid])).affectedRows,
    ).toBe(0);
    expect((await t.db.query("delete from stumbles where id = $1", [sid])).affectedRows).toBe(0);
    expect(
      (await t.db.query("update drafts set html = 'x' where user_id = $1", [A])).affectedRows,
    ).toBe(0);
    expect((await t.db.query("delete from drafts where user_id = $1", [A])).affectedRows).toBe(0);
    await expect(
      t.db.query(
        "insert into stumbles(user_id, occurred_on, title) values ($1, '2026-12-03', 'x')",
        [A],
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("stumbles", () => {
  test("学習者は自分の stumbles を作成・更新でき、他人のは見えない", async () => {
    await insertStumble(B, "Bのつまずき");
    await t.asUser(A);
    const { rows: created } = await t.db.query<{ id: string }>(
      "insert into stumbles(user_id, occurred_on, title) values ($1, '2026-12-03', 'Aのつまずき') returning id",
      [A],
    );
    const id = created[0].id;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    await t.db.query("update stumbles set resolved = true where id = $1", [id]);
    const { rows } = await t.db.query<{ title: string; resolved: boolean }>(
      "select title, resolved from stumbles",
    );
    expect(rows).toEqual([{ title: "Aのつまずき", resolved: true }]);
    expect((await t.db.query("delete from stumbles where id = $1", [id])).affectedRows).toBe(1);
  });

  test("学習者は他人名義の stumbles を作れない", async () => {
    await t.asUser(A);
    await expect(
      t.db.query(
        "insert into stumbles(user_id, occurred_on, title) values ($1, '2026-12-03', 'x')",
        [B],
      ),
    ).rejects.toThrow(/row-level security/);
  });

  test("学習者は自分の stumbles を他人名義に付け替えられない", async () => {
    await t.asUser(A);
    const { rows } = await t.db.query<{ id: string }>(
      "insert into stumbles(user_id, occurred_on, title) values ($1, '2026-12-03', 'x') returning id",
      [A],
    );
    await expect(
      t.db.query("update stumbles set user_id = $1 where id = $2", [B, rows[0].id]),
    ).rejects.toThrow(/row-level security/);
  });

  test("学習者は他人の stumbles を更新・削除できない", async () => {
    const id = await insertStumble(B);
    await t.asUser(A);
    expect(
      (await t.db.query("update stumbles set title = 'x' where id = $1", [id])).affectedRows,
    ).toBe(0);
    expect((await t.db.query("delete from stumbles where id = $1", [id])).affectedRows).toBe(0);
  });
});

describe("drafts", () => {
  test("学習者は自分の drafts を保存・更新・削除でき、他人のは見えない", async () => {
    await insertDraft(B);
    await t.asUser(A);
    await t.db.query(
      `insert into drafts(user_id, assignment_id, html) values ($1, 'html-01', 'a')
       on conflict (user_id, assignment_id) do update set html = excluded.html`,
      [A],
    );
    await t.db.query(
      `insert into drafts(user_id, assignment_id, html) values ($1, 'html-01', 'b')
       on conflict (user_id, assignment_id) do update set html = excluded.html`,
      [A],
    );
    const { rows } = await t.db.query<{ user_id: string; html: string }>(
      "select user_id, html from drafts",
    );
    expect(rows).toEqual([{ user_id: A, html: "b" }]);
    expect(
      (await t.db.query("delete from drafts where user_id = $1", [A])).affectedRows,
    ).toBe(1);
  });

  test("学習者は他人名義の drafts を作れず、他人の drafts を変えられない", async () => {
    await insertDraft(B);
    await t.asUser(A);
    await expect(
      t.db.query("insert into drafts(user_id, assignment_id) values ($1, 'x')", [B]),
    ).rejects.toThrow(/row-level security/);
    expect(
      (await t.db.query("update drafts set html = 'x' where user_id = $1", [B])).affectedRows,
    ).toBe(0);
    expect((await t.db.query("delete from drafts where user_id = $1", [B])).affectedRows).toBe(0);
  });

  test("学習者は自分の drafts を他人名義に付け替えられない", async () => {
    await insertDraft(A);
    await t.asUser(A);
    await expect(
      t.db.query("update drafts set user_id = $1 where user_id = $2", [B, A]),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("drafts の楽観的排他制御（saveDraft と同じ SQL の形）", () => {
  /** PostgREST が JSON で返す updated_at の文字列（to_json と同じ形） */
  async function readUpdatedAt(): Promise<string> {
    const { rows } = await t.db.query<{ u: string }>(
      "select to_json(updated_at) #>> '{}' as u from drafts where user_id = $1 and assignment_id = 'html-01'",
      [A],
    );
    return rows[0].u;
  }

  /** saveDraft の update: 自分の行で、updated_at が基準と同じときだけ */
  async function conditionalUpdate(html: string, newUpdatedAt: string, base: string) {
    return t.db.query<{ u: string }>(
      `update drafts set html = $1, updated_at = $2
       where user_id = $3 and assignment_id = 'html-01' and updated_at = $4::timestamptz
       returning to_json(updated_at) #>> '{}' as u`,
      [html, newUpdatedAt, A, base],
    );
  }

  test("読み込んだときの updated_at（DB 既定の now() でマイクロ秒まである）で更新でき、古い基準では0行", async () => {
    await insertDraft(A);
    await t.asUser(A);
    const loaded = await readUpdatedAt();

    const first = await conditionalUpdate("tab1", "2030-01-01T00:00:00.123Z", loaded);
    expect(first.affectedRows).toBe(1);
    // 返ってきた文字列（+00:00 の形）を次の基準にできる
    const savedAt = first.rows[0].u;
    expect(savedAt).toBe("2030-01-01T00:00:00.123+00:00");
    expect((await conditionalUpdate("tab1-again", "2030-01-01T00:00:01.000Z", savedAt)).affectedRows).toBe(1);

    // 古い画面（最初に読み込んだ基準のまま）の保存は0行 = 上書きしない
    expect((await conditionalUpdate("stale", "2030-01-01T00:00:02.000Z", loaded)).affectedRows).toBe(0);
    expect((await conditionalUpdate("stale", "2030-01-01T00:00:02.000Z", savedAt)).affectedRows).toBe(0);
    const { rows } = await t.db.query<{ html: string }>("select html from drafts where user_id = $1", [A]);
    expect(rows).toEqual([{ html: "tab1-again" }]);
  });

  test("下書きが無いつもりの insert は、ほかの画面が先に作っていたら一意制約違反（23505）", async () => {
    await insertDraft(A);
    await t.asUser(A);
    await expect(
      t.db.query("insert into drafts(user_id, assignment_id, html) values ($1, 'html-01', 'x') returning updated_at", [A]),
    ).rejects.toMatchObject({ code: "23505" });
  });

  test("他人の下書きは、基準が合っていても更新できない（0行）", async () => {
    await insertDraft(B);
    await t.asService();
    const { rows } = await t.db.query<{ u: string }>(
      "select to_json(updated_at) #>> '{}' as u from drafts where user_id = $1",
      [B],
    );
    await t.asUser(A);
    const res = await t.db.query(
      "update drafts set html = 'x' where user_id = $1 and assignment_id = 'html-01' and updated_at = $2::timestamptz",
      [B, rows[0].u],
    );
    expect(res.affectedRows).toBe(0);
  });
});

describe("anon（未ログイン）", () => {
  test.each(TABLES)("anon は %s を読めない", async (table) => {
    await insertSubmission(A);
    await insertDraft(A);
    await insertStumble(A);
    await t.asAnon();
    await expect(t.db.query(`select * from ${table}`)).rejects.toThrow(/permission denied/);
  });

  test.each(TABLES)("anon は %s に書き込めない", async (table) => {
    await t.asAnon();
    await expect(t.db.query(`delete from ${table}`)).rejects.toThrow(/permission denied/);
  });
});

describe("関数の実行権限", () => {
  test("anon は is_mentor() を実行できない", async () => {
    await t.asAnon();
    await expect(t.db.query("select public.is_mentor()")).rejects.toThrow(
      /permission denied for function is_mentor/,
    );
  });

  test("authenticated は handle_new_user() を実行できない", async () => {
    await t.asUser(A);
    await expect(t.db.query("select public.handle_new_user()")).rejects.toThrow(
      /permission denied for function handle_new_user/,
    );
    const { rows } = await t.db.query<{ ok: boolean }>(
      "select has_function_privilege('public.handle_new_user()', 'execute') as ok",
    );
    expect(rows).toEqual([{ ok: false }]);
  });
});

describe("日時列", () => {
  test("日時列は not null で既定値 now() を持つ（development_started_at だけは null 可で既定値なし）", async () => {
    const { rows } = await t.db.query<{ col: string; is_nullable: string; column_default: string }>(
      `select table_name || '.' || column_name as col, is_nullable, column_default
       from information_schema.columns
       where table_schema = 'public' and data_type = 'timestamp with time zone'
       order by 1`,
    );
    expect(rows).toEqual([
      ...[
        "ai_conversations.created_at",
        "ai_messages.created_at",
        "artifact_reviews.created_at",
        "drafts.updated_at",
        "error_logs.created_at",
        "phase_artifacts.created_at",
        "profiles.created_at",
      ].map((col) => ({ col, is_nullable: "NO", column_default: "now()" })),
      { col: "profiles.development_started_at", is_nullable: "YES", column_default: null },
      ...[
        "project_versions.created_at",
        "projects.created_at",
        "projects.updated_at",
        "stumbles.created_at",
        "submissions.created_at",
        "target_date_changes.created_at",
      ].map((col) => ({ col, is_nullable: "NO", column_default: "now()" })),
    ]);
  });
});

describe("全テーブル", () => {
  test("RLS が有効になっている", async () => {
    const { rows } = await t.db.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' order by c.relname`,
    );
    expect(rows).toEqual(
      [...TABLES]
        .sort()
        .map((relname) => ({ relname, relrowsecurity: true })),
    );
  });
});
