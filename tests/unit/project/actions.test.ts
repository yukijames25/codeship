import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Row = Record<string, unknown>;
type DbError = { code: string; message: string };
type Who = "user" | "admin";

/**
 * projects / project_versions / profiles だけを持つ、メモリ上の小さな DB。
 * user のクライアントは RLS（自分の行だけ）と列の権限（migration の grant）をまねる。
 */
function fakeDb() {
  const db = {
    tables: { profiles: [], projects: [], project_versions: [] } as Record<string, Row[]>,
    writes: [] as { who: Who; table: string; op: "insert" | "update"; values: Row }[],
    failOn: null as null | { table: string; op: "insert" | "update" | "select"; who?: Who },
    /** insert の直前に呼ぶ（同時に作られた、などをまねる） */
    beforeInsert: null as null | ((table: string) => void),
    seq: 0,
  };

  const USER_INSERT: Record<string, string[]> = {
    projects: ["user_id", "app_no", "name", "files"],
    project_versions: ["project_id", "user_id", "files", "note"],
  };
  const USER_UPDATE: Record<string, string[]> = { projects: ["name", "files", "updated_at"] };

  function client(who: Who, uid: () => string | null) {
    const visible = (table: string, row: Row) =>
      who === "admin" || table === "profiles" ? true : row.user_id === uid();

    function from(table: string) {
      const q = {
        op: "select" as "select" | "insert" | "update",
        values: null as Row | null,
        filters: [] as ((r: Row) => boolean)[],
        order: null as null | { col: string; asc: boolean },
        limit: Infinity,
        returning: false,
        count: false,
        mode: "many" as "many" | "single" | "maybe",
        cols: null as string[] | null,
      };
      const fail = (): { error: DbError } | null =>
        db.failOn && db.failOn.table === table && db.failOn.op === q.op && (!db.failOn.who || db.failOn.who === who)
          ? { error: { code: "XX000", message: "boom" } }
          : null;

      function run(): { data: unknown; error: DbError | null; count?: number } {
        const failed = fail();
        if (failed) return { data: null, ...failed };
        const rows = db.tables[table];
        let out: Row[];
        if (q.op === "insert") {
          db.beforeInsert?.(table);
          const v = q.values!;
          if (who === "user") {
            const bad = Object.keys(v).filter((k) => !USER_INSERT[table]?.includes(k));
            if (bad.length) return { data: null, error: { code: "42501", message: `insert ${bad}` } };
            if (v.user_id !== uid()) return { data: null, error: { code: "42501", message: "rls" } };
            if (table === "project_versions") {
              const p = db.tables.projects.find((r) => r.id === v.project_id);
              if (!p || p.user_id !== uid()) return { data: null, error: { code: "42501", message: "rls" } };
            }
          }
          if (
            table === "projects" &&
            rows.some((r) => r.user_id === v.user_id && r.app_no === (v.app_no ?? 1))
          ) {
            return { data: null, error: { code: "23505", message: "duplicate" } };
          }
          const now = new Date(Date.now() + db.seq).toISOString();
          db.seq += 1;
          const row: Row =
            table === "projects"
              ? { id: crypto.randomUUID(), app_no: 1, name: "", public_id: null, published_version_id: null, created_at: now, updated_at: now, ...v }
              : { id: crypto.randomUUID(), note: "", created_at: now, ...v };
          rows.push(row);
          db.writes.push({ who, table, op: "insert", values: v });
          out = [row];
        } else if (q.op === "update") {
          const v = q.values!;
          if (who === "user") {
            const bad = Object.keys(v).filter((k) => !USER_UPDATE[table]?.includes(k));
            if (bad.length) return { data: null, error: { code: "42501", message: `update ${bad}` } };
          }
          if (table === "projects" && v.published_version_id) {
            const ver = db.tables.project_versions.find((r) => r.id === v.published_version_id);
            const targets = rows.filter((r) => q.filters.every((f) => f(r)));
            if (!ver || targets.some((t) => t.id !== ver.project_id)) {
              return { data: null, error: { code: "23503", message: "fk" } };
            }
          }
          if (typeof v.public_id === "string" && !/^[A-Za-z0-9_-]{22}$/.test(v.public_id)) {
            return { data: null, error: { code: "23514", message: "check" } };
          }
          out = rows.filter((r) => visible(table, r) && q.filters.every((f) => f(r)));
          for (const r of out) Object.assign(r, v);
          db.writes.push({ who, table, op: "update", values: v });
        } else {
          out = rows.filter((r) => visible(table, r) && q.filters.every((f) => f(r)));
          if (q.order) {
            const { col, asc } = q.order;
            out = [...out].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (asc ? 1 : -1));
          }
          out = out.slice(0, q.limit);
          if (q.count) return { data: null, error: null, count: out.length };
        }
        const copy = out.map((r) =>
          structuredClone(q.cols ? Object.fromEntries(q.cols.map((c) => [c, r[c]])) : r),
        );
        if (q.mode === "single") {
          return copy.length === 1
            ? { data: copy[0], error: null }
            : { data: null, error: { code: "PGRST116", message: "not one row" } };
        }
        if (q.mode === "maybe") return { data: copy[0] ?? null, error: null };
        return { data: q.op === "select" || q.returning ? copy : null, error: null };
      }

      const b: Record<string, unknown> = {
        select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
          if (q.op !== "select") q.returning = true;
          if (_cols && _cols !== "*") q.cols = _cols.split(",").map((c) => c.trim());
          if (opts?.head) q.count = true;
          return b;
        },
        insert: (v: Row) => ((q.op = "insert"), (q.values = v), b),
        update: (v: Row) => ((q.op = "update"), (q.values = v), b),
        eq: (col: string, val: unknown) => (q.filters.push((r) => r[col] === val), b),
        gte: (col: string, val: string) => (q.filters.push((r) => Date.parse(String(r[col])) >= Date.parse(val)), b),
        order: (col: string, opts?: { ascending?: boolean }) => ((q.order = { col, asc: opts?.ascending ?? true }), b),
        limit: (n: number) => ((q.limit = n), b),
        single: () => ((q.mode = "single"), Promise.resolve(run())),
        maybeSingle: () => ((q.mode = "maybe"), Promise.resolve(run())),
        then: (resolve: (r: unknown) => unknown, reject: (e: unknown) => unknown) =>
          Promise.resolve(run()).then(resolve, reject),
      };
      return b;
    }
    return { from: vi.fn(from) };
  }
  return { db, client };
}

let fake = fakeDb();
let currentUser: string | null = "user-1";

const createSupabaseServerClient = vi.fn(async () => fake.client("user", () => currentUser));
const createSupabaseAdminClient = vi.fn(() => fake.client("admin", () => null));
const getUserIdOrNull = vi.fn(async () => currentUser);
const revalidatePath = vi.fn();

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient }));
vi.mock("@/lib/auth", () => ({ getUserIdOrNull }));
vi.mock("next/cache", () => ({ revalidatePath }));
const logError = vi.fn(async () => {});
vi.mock("@/lib/error-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/error-log")>()),
  logError,
}));

const {
  createProject,
  saveProjectDraft,
  saveProjectVersion,
  restoreProjectVersion,
  publishProject,
  unpublishProject,
  refreshProjectLib,
} = await import("@/app/development/project/actions");
const { loadOwnProject, listVersions, loadVersion } = await import("@/lib/project/server");
const { loadProjectTemplate } = await import("@/lib/project/templates");

const SESSION_EXPIRED = "ログインが切れました。もう一度ログインしてください";
const NOT_IN_DEVELOPMENT = "先に開発期へ進んでください";
const CONFLICT = "別の画面で変わりました。ページを読みこみ直してください";
const DAILY_LIMIT = "今日の保存は200回までです";
const NOT_READY = "公開の準備ができていません（メンターに伝えてください）";

const FILES = { "index.html": "<h1>やあ</h1>", "app.js": "console.log(1)" };

function profile(id: string, phase: string) {
  fake.db.tables.profiles.push({ id, phase });
}

/** いまのユーザーのプロジェクトの updated_at（画面が持つ base）。無ければ形だけの値 */
function cur(): string {
  const p = fake.db.tables.projects.find((x) => x.user_id === currentUser);
  return p ? String(p.updated_at) : "2026-12-09T00:00:00.000Z";
}

async function created(): Promise<{ projectId: string; updatedAt: string }> {
  const r = await createProject("empty");
  if (!r.ok) throw new Error(r.message);
  const p = fake.db.tables.projects.find((x) => x.id === r.projectId)!;
  return { projectId: r.projectId, updatedAt: String(p.updated_at) };
}

beforeEach(() => {
  vi.clearAllMocks();
  fake = fakeDb();
  currentUser = "user-1";
  profile("user-1", "development");
  profile("user-2", "development");
  vi.stubEnv("PUBLIC_APP_HOST", "pub.example.test");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("共通", () => {
  test("ログインしていなければ、どれも断って何も書かない", async () => {
    currentUser = null;
    for (const r of [
      await createProject("empty"),
      await saveProjectDraft(FILES, "2026-12-09T00:00:00.000Z"),
      await saveProjectVersion(FILES, "", cur()),
      await restoreProjectVersion("v1", cur()),
      await publishProject(FILES, cur()),
      await unpublishProject(),
    ]) {
      expect(r).toEqual({ ok: false, message: SESSION_EXPIRED });
    }
    expect(fake.db.writes).toHaveLength(0);
  });

  test("基礎期の人は作れない・保存できない・公開できない", async () => {
    fake.db.tables.profiles[0].phase = "basics";
    expect(await createProject("empty")).toEqual({ ok: false, message: NOT_IN_DEVELOPMENT });
    expect(await saveProjectDraft(FILES, "x")).toEqual({ ok: false, message: NOT_IN_DEVELOPMENT });
    expect(await saveProjectVersion(FILES, "", cur())).toEqual({ ok: false, message: NOT_IN_DEVELOPMENT });
    expect(await restoreProjectVersion("v1", cur())).toEqual({ ok: false, message: NOT_IN_DEVELOPMENT });
    expect(await publishProject(FILES, cur())).toEqual({ ok: false, message: NOT_IN_DEVELOPMENT });
    expect(await unpublishProject()).toEqual({ ok: false, message: NOT_IN_DEVELOPMENT });
    expect(fake.db.writes).toHaveLength(0);
  });

  test("不正なパスのファイルは日本語のメッセージで断る", async () => {
    const { updatedAt } = await created();
    const bad = { "index.html": "x", "../evil.js": "y" };
    for (const r of [await saveProjectDraft(bad, updatedAt), await saveProjectVersion(bad, "", cur()), await publishProject(bad, cur())]) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toContain("「../evil.js」という名前は使えません");
    }
    expect(fake.db.tables.project_versions).toHaveLength(0);
  });

  test("index.html が無ければ断る", async () => {
    const { updatedAt } = await created();
    const r = await saveProjectDraft({ "app.js": "x" }, updatedAt);
    expect(r).toEqual({ ok: false, message: "index.html が必要です。" });
  });

  test("プロジェクトがまだ無ければ保存できない", async () => {
    const r = await saveProjectVersion(FILES, "", cur());
    expect(r.ok).toBe(false);
    expect(fake.db.tables.project_versions).toHaveLength(0);
  });
});

describe("createProject", () => {
  test("ひな形の中身で作る（列は user_id・app_no・name・files だけ）", async () => {
    const r = await createProject("shift");
    expect(r.ok).toBe(true);
    const [p] = fake.db.tables.projects;
    expect(p.user_id).toBe("user-1");
    expect(p.app_no).toBe(1);
    expect(Object.keys(p.files as object)).toContain("index.html");
    expect(Object.keys(p.files as object)).toContain("lib/crypto.js");
    expect(fake.db.writes.every((w) => w.who === "user")).toBe(true);
  });

  test("2回作っても1つ（同じ id を返す）", async () => {
    const a = await createProject("empty");
    const b = await createProject("shift");
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(b.projectId).toBe(a.projectId);
    expect(fake.db.tables.projects).toHaveLength(1);
  });

  test("知らないひな形は断る", async () => {
    const r = await createProject("../etc" as never);
    expect(r.ok).toBe(false);
    expect(fake.db.tables.projects).toHaveLength(0);
  });
});

describe("saveProjectDraft", () => {
  test("base が今の updated_at と同じなら保存して、新しい updatedAt を返す", async () => {
    const { updatedAt } = await created();
    const r = await saveProjectDraft(FILES, updatedAt);
    expect(r.ok).toBe(true);
    const [p] = fake.db.tables.projects;
    expect(p.files).toEqual(FILES);
    if (r.ok) {
      expect(r.updatedAt).toBe(p.updated_at);
      expect(r.updatedAt).not.toBe(updatedAt);
      // 続けて、返ってきた updatedAt を base にして保存できる
      expect((await saveProjectDraft({ ...FILES, "app.js": "2" }, r.updatedAt)).ok).toBe(true);
    }
  });

  test("base が古ければ断り、中身を上書きしない", async () => {
    const { updatedAt } = await created();
    const first = await saveProjectDraft(FILES, updatedAt);
    expect(first.ok).toBe(true);
    const stale = await saveProjectDraft({ "index.html": "古い中身" }, updatedAt);
    expect(stale).toEqual({ ok: false, message: CONFLICT });
    expect(fake.db.tables.projects[0].files).toEqual(FILES);
  });

  test("版の保存のあとに届いた、古い base の自動保存は断られる", async () => {
    const { updatedAt } = await created();
    const ver = await saveProjectVersion({ "index.html": "新しい" }, "", cur());
    expect(ver.ok).toBe(true);
    const late = await saveProjectDraft({ "index.html": "古い" }, updatedAt);
    expect(late).toEqual({ ok: false, message: CONFLICT });
    expect(fake.db.tables.projects[0].files).toEqual({ "index.html": "新しい" });
  });

  test("ほかの人のプロジェクトは書きかえない", async () => {
    const { updatedAt } = await created();
    currentUser = "user-2";
    const r = await saveProjectDraft({ "index.html": "のっとり" }, updatedAt);
    expect(r.ok).toBe(false);
    expect(fake.db.tables.projects[0].files).not.toEqual({ "index.html": "のっとり" });
  });
});

describe("saveProjectVersion", () => {
  test("版が1つ増え、書きかけも同じ中身になる", async () => {
    await created();
    const r = await saveProjectVersion(FILES, "ログインを作った", cur());
    expect(r.ok).toBe(true);
    expect(fake.db.tables.project_versions).toHaveLength(1);
    const [v] = fake.db.tables.project_versions;
    const [p] = fake.db.tables.projects;
    expect(v).toMatchObject({ project_id: p.id, user_id: "user-1", files: FILES, note: "ログインを作った" });
    expect(p.files).toEqual(FILES);
    if (r.ok) {
      expect(r.versionId).toBe(v.id);
      expect(r.updatedAt).toBe(p.updated_at);
    }
  });

  test("ひとことが長すぎれば断る", async () => {
    await created();
    const r = await saveProjectVersion(FILES, "あ".repeat(201), cur());
    expect(r.ok).toBe(false);
    expect(fake.db.tables.project_versions).toHaveLength(0);
  });

  test("今日の保存が200回なら断る（昨日の分は数えない）", async () => {
    const { projectId } = await created();
    const today = new Date().toISOString();
    for (let i = 0; i < 200; i++) {
      fake.db.tables.project_versions.push({ id: `old${i}`, project_id: projectId, user_id: "user-1", files: FILES, note: "", created_at: today });
    }
    expect(await saveProjectVersion(FILES, "", cur())).toEqual({ ok: false, message: DAILY_LIMIT });
    expect(await publishProject(FILES, cur())).toEqual({ ok: false, message: DAILY_LIMIT });
    for (const v of fake.db.tables.project_versions) v.created_at = "2000-01-01T00:00:00.000Z";
    expect((await saveProjectVersion(FILES, "", cur())).ok).toBe(true);
  });

  test("版を足せなければ ok:false。書きかけは書けたので、その updatedAt を返す", async () => {
    await created();
    fake.db.failOn = { table: "project_versions", op: "insert" };
    const r = await saveProjectVersion(FILES, "", cur());
    expect(r).toEqual({
      ok: false,
      message: "保存できませんでした。時間をおいてもう一度お試しください",
      updatedAt: fake.db.tables.projects[0].updated_at,
    });
    expect(fake.db.tables.projects[0].files).toEqual(FILES);
  });

  test("書きかけを書けなければ ok:false で、版も足さない", async () => {
    await created();
    fake.db.failOn = { table: "projects", op: "update" };
    expect(await saveProjectVersion(FILES, "", cur())).toEqual({
      ok: false,
      message: "保存できませんでした。時間をおいてもう一度お試しください",
    });
    expect(fake.db.tables.project_versions).toHaveLength(0);
  });
});

describe("restoreProjectVersion", () => {
  test("その版の中身で新しい版を作り、書きかけも戻す", async () => {
    await created();
    const first = await saveProjectVersion({ "index.html": "はじめ" }, "", cur());
    await saveProjectVersion({ "index.html": "つぎ" }, "", cur());
    if (!first.ok) throw new Error();
    const old = fake.db.tables.project_versions.find((v) => v.id === first.versionId)!;
    old.created_at = "2026-12-03T16:00:00.000Z"; // 日本時間 12/4 1:00
    const r = await restoreProjectVersion(first.versionId, cur());
    expect(r.ok).toBe(true);
    expect(fake.db.tables.project_versions).toHaveLength(3);
    const newest = fake.db.tables.project_versions[2];
    expect(newest).toMatchObject({ files: { "index.html": "はじめ" }, note: "12月4日の版に戻す" });
    expect(fake.db.tables.projects[0].files).toEqual({ "index.html": "はじめ" });
    if (r.ok) {
      expect(r.versionId).toBe(newest.id);
      expect(r.files).toEqual({ "index.html": "はじめ" });
      expect(r.updatedAt).toBe(fake.db.tables.projects[0].updated_at);
    }
  });

  test("ほかの人の版には戻せない", async () => {
    await created();
    const v = await saveProjectVersion(FILES, "", cur());
    if (!v.ok) throw new Error();
    currentUser = "user-2";
    await created();
    const r = await restoreProjectVersion(v.versionId, cur());
    expect(r.ok).toBe(false);
    expect(fake.db.tables.project_versions).toHaveLength(1);
  });

  test("見つからない版は断る", async () => {
    await created();
    expect((await restoreProjectVersion("nope", cur())).ok).toBe(false);
  });
});

describe("publishProject / unpublishProject", () => {
  test("公開で URL が返り、public_id と published_version_id は admin で書く", async () => {
    await created();
    const r = await publishProject(FILES, cur());
    expect(r.ok).toBe(true);
    const [p] = fake.db.tables.projects;
    const [v] = fake.db.tables.project_versions;
    expect(v).toMatchObject({ note: "公開", files: FILES });
    expect(p.files).toEqual(FILES);
    expect(p.public_id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(p.published_version_id).toBe(v.id);
    if (r.ok) {
      expect(r.url).toBe(`https://pub.example.test/p/${p.public_id}/`);
      expect(r.versionId).toBe(v.id);
      expect(r.updatedAt).toBe(p.updated_at);
    }
    const publicWrites = fake.db.writes.filter((w) => "public_id" in w.values || "published_version_id" in w.values);
    expect(publicWrites.length).toBeGreaterThan(0);
    expect(publicWrites.every((w) => w.who === "admin")).toBe(true);
  });

  test("2回目の公開で同じ public_id、版は新しいもの", async () => {
    await created();
    const a = await publishProject(FILES, cur());
    const b = await publishProject({ "index.html": "2回目" }, cur());
    if (!a.ok || !b.ok) throw new Error("publish failed");
    expect(b.url).toBe(a.url);
    expect(b.versionId).not.toBe(a.versionId);
    expect(fake.db.tables.projects[0].published_version_id).toBe(b.versionId);
  });

  test("非公開で public_id と published_version_id が null になる", async () => {
    await created();
    await publishProject(FILES, cur());
    expect(await unpublishProject()).toEqual({ ok: true });
    expect(fake.db.tables.projects[0]).toMatchObject({ public_id: null, published_version_id: null });
  });

  test("非公開にしてからまた公開すると、新しい public_id になる", async () => {
    await created();
    const a = await publishProject(FILES, cur());
    await unpublishProject();
    const b = await publishProject(FILES, cur());
    if (!a.ok || !b.ok) throw new Error("publish failed");
    expect(b.url).not.toBe(a.url);
  });

  test("PUBLIC_APP_HOST が無ければ断り、何も書かない", async () => {
    await created();
    const before = fake.db.writes.length;
    vi.stubEnv("PUBLIC_APP_HOST", "");
    expect(await publishProject(FILES, cur())).toEqual({ ok: false, message: NOT_READY });
    expect(fake.db.writes).toHaveLength(before);
  });

  test("ほかの人のプロジェクトを非公開にはできない", async () => {
    await created();
    await publishProject(FILES, cur());
    currentUser = "user-2";
    const r = await unpublishProject();
    expect(r.ok).toBe(false);
    expect(fake.db.tables.projects[0].public_id).not.toBeNull();
  });
});

describe("古い base の版の保存・公開・版に戻す（別の画面の新しい書きかけを消さない）", () => {
  /** 別の画面の自動保存で、書きかけが新しくなったあとの状態を作る。古い base を返す */
  async function staleBase(): Promise<string> {
    await created();
    const v = await saveProjectVersion({ "index.html": "はじめ" }, "", cur());
    if (!v.ok) throw new Error(v.message);
    const old = cur();
    const other = await saveProjectDraft({ "index.html": "スマホで書いた新しい中身" }, old);
    if (!other.ok) throw new Error(other.message);
    return old;
  }

  function snapshot() {
    return structuredClone({ projects: fake.db.tables.projects, versions: fake.db.tables.project_versions });
  }

  test("saveProjectVersion は断り、版も書きかけも書かない", async () => {
    const old = await staleBase();
    const before = snapshot();
    expect(await saveProjectVersion({ "index.html": "古い画面" }, "", old)).toEqual({ ok: false, message: CONFLICT });
    expect(snapshot()).toEqual(before);
  });

  test("publishProject は断り、公開もしない", async () => {
    const old = await staleBase();
    const before = snapshot();
    expect(await publishProject({ "index.html": "古い画面" }, old)).toEqual({ ok: false, message: CONFLICT });
    expect(snapshot()).toEqual(before);
    expect(fake.db.tables.projects[0].public_id).toBeNull();
  });

  test("restoreProjectVersion は断り、書きかけを戻さない", async () => {
    const old = await staleBase();
    const [v] = fake.db.tables.project_versions;
    const before = snapshot();
    expect(await restoreProjectVersion(String(v.id), old)).toEqual({ ok: false, message: CONFLICT });
    expect(snapshot()).toEqual(before);
  });

  test("base の形がおかしければ、どれも断って何も書かない", async () => {
    await created();
    const [v] = [await saveProjectVersion(FILES, "", cur())];
    if (!v.ok) throw new Error();
    const before = fake.db.writes.length;
    for (const bad of ["", "きのう", 0 as never, null as never]) {
      expect(await saveProjectDraft(FILES, bad)).toEqual({ ok: false, message: CONFLICT });
      expect(await saveProjectVersion(FILES, "", bad)).toEqual({ ok: false, message: CONFLICT });
      expect(await publishProject(FILES, bad)).toEqual({ ok: false, message: CONFLICT });
      expect(await restoreProjectVersion(v.versionId, bad)).toEqual({ ok: false, message: CONFLICT });
    }
    expect(fake.db.writes).toHaveLength(before);
  });

  test("ほかの人の base をまねても、その人のプロジェクトは書きかえない（CAS は自分の行だけ）", async () => {
    await created();
    const victimBase = cur();
    const victimFiles = structuredClone(fake.db.tables.projects[0].files);
    currentUser = "user-2";
    await created();
    const mine = fake.db.tables.projects.find((p) => p.user_id === "user-2")!;
    // 自分の行の updated_at が相手と同じでも、書くのは自分の行だけ
    mine.updated_at = victimBase;
    expect((await saveProjectDraft({ "index.html": "のっとり" }, victimBase)).ok).toBe(true);
    const victim = fake.db.tables.projects.find((p) => p.user_id === "user-1")!;
    expect(victim.files).toEqual(victimFiles);
    expect(victim.updated_at).toBe(victimBase);
    expect(mine.files).toEqual({ "index.html": "のっとり" });
  });
});

describe("createProject の同時作成（23505）", () => {
  test("先にできたほうを返す", async () => {
    fake.db.beforeInsert = (table) => {
      if (table !== "projects") return;
      fake.db.beforeInsert = null;
      // 読んだあと・書く前に、別のリクエストが作った
      fake.db.tables.projects.push({
        id: "other-request",
        user_id: "user-1",
        app_no: 1,
        name: "",
        files: FILES,
        public_id: null,
        published_version_id: null,
        created_at: "2026-12-09T00:00:00.000Z",
        updated_at: "2026-12-09T00:00:00.000Z",
      });
    };
    expect(await createProject("empty")).toEqual({ ok: true, projectId: "other-request" });
    expect(fake.db.tables.projects).toHaveLength(1);
  });
});

describe("publishProject の途中の失敗", () => {
  test("公開の書きこみ（admin）に失敗しても、書きかけは書けたので updatedAt を返す", async () => {
    await created();
    fake.db.failOn = { table: "projects", op: "update", who: "admin" };
    const r = await publishProject(FILES, cur());
    expect(r).toEqual({
      ok: false,
      message: "公開できませんでした。時間をおいてもう一度お試しください",
      updatedAt: fake.db.tables.projects[0].updated_at,
    });
    expect(fake.db.tables.projects[0].public_id).toBeNull();
    // 返った updatedAt で、続けて自動保存できる（衝突にならない）
    if (!r.ok && r.updatedAt) expect((await saveProjectDraft(FILES, r.updatedAt)).ok).toBe(true);
  });

  test("版を足せなくても、updatedAt を返す", async () => {
    await created();
    fake.db.failOn = { table: "project_versions", op: "insert" };
    const r = await publishProject(FILES, cur());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.updatedAt).toBe(fake.db.tables.projects[0].updated_at);
    expect(fake.db.tables.projects[0].public_id).toBeNull();
  });
});

describe("src/lib/project/server", () => {
  test("loadOwnProject・listVersions（新しい順、files なし）・loadVersion", async () => {
    await created();
    await saveProjectVersion({ "index.html": "1" }, "一", cur());
    await saveProjectVersion({ "index.html": "2" }, "二", cur());
    const supabase = await createSupabaseServerClient();
    const project = await loadOwnProject(supabase as never, "user-1");
    expect(project?.files).toEqual({ "index.html": "2" });
    const versions = await listVersions(supabase as never, project!.id);
    expect(versions.map((v) => v.note)).toEqual(["二", "一"]);
    expect(versions[0]).not.toHaveProperty("files");
    const v = await loadVersion(supabase as never, versions[1].id);
    expect(v?.files).toEqual({ "index.html": "1" });
    expect(await loadOwnProject(supabase as never, "user-2")).toBeNull();
  });
});

describe("refreshProjectLib（部品を新しくする）", () => {
  const NO_LIB = "このプロジェクトには部品（lib/）がありません";

  /** shift で作り、lib/ を古くし（store.js を古く・ひな形の lib を1つ消す）、自分の lib/mine.js を足して保存したプロジェクト */
  async function oldShiftProject(): Promise<Record<string, string>> {
    expect((await createProject("shift")).ok).toBe(true);
    const template = loadProjectTemplate("shift");
    const old: Record<string, string> = { ...template, "lib/store.js": "// 古い store", "lib/mine.js": "// わたしの部品" };
    delete old["lib/crypto.js"];
    const saved = await saveProjectDraft(old, cur());
    if (!saved.ok) throw new Error(saved.message);
    return old;
  }

  test("画面が送った今の中身（未保存の編集をふくむ）の lib/ だけを入れかえ、版を1つ足す", async () => {
    const old = await oldShiftProject();
    const template = loadProjectTemplate("shift");
    const onScreen = { ...old, "app.js": "// まだ保存していない編集" };
    const r = await refreshProjectLib(onScreen, cur());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const path of Object.keys(template).filter((p) => p.startsWith("lib/"))) {
      expect(r.files[path]).toBe(template[path]);
    }
    expect(r.files["app.js"]).toBe("// まだ保存していない編集");
    expect(r.files["lib/mine.js"]).toBe("// わたしの部品");
    for (const path of ["index.html", "style.css", "config.js"]) expect(r.files[path]).toBe(old[path]);
    expect(fake.db.tables.project_versions).toHaveLength(1);
    const [v] = fake.db.tables.project_versions;
    expect(v).toMatchObject({ note: "部品を新しくする", files: r.files });
    expect(r.versionId).toBe(v.id);
    expect(fake.db.tables.projects[0].files).toEqual(r.files);
    expect(r.updatedAt).toBe(fake.db.tables.projects[0].updated_at);
    expect(revalidatePath).toHaveBeenCalled();
  });

  test("もう新しければ何も書かず、versionId: null と同じ base を返す", async () => {
    const old = await oldShiftProject();
    const first = await refreshProjectLib(old, cur());
    if (!first.ok) throw new Error(first.message);
    const writes = fake.db.writes.length;
    const again = await refreshProjectLib(first.files, first.updatedAt);
    expect(again).toEqual({ ok: true, files: first.files, versionId: null, updatedAt: first.updatedAt });
    expect(fake.db.writes).toHaveLength(writes);
    expect(fake.db.tables.project_versions).toHaveLength(1);
  });

  test("lib/store.js の無いプロジェクトは断り、何も書かない", async () => {
    const { updatedAt } = await created();
    expect(await refreshProjectLib(FILES, updatedAt)).toEqual({ ok: false, message: NO_LIB });
    expect(fake.db.writes.filter((w) => w.op === "update")).toHaveLength(0);
    expect(fake.db.tables.project_versions).toHaveLength(0);
  });

  test("ログインなし・基礎期・古い base は、ほかの処理と同じ文で断り、何も書かない", async () => {
    const old = await oldShiftProject();
    const staleBase = cur();
    expect((await saveProjectDraft(old, staleBase)).ok).toBe(true);
    expect(await refreshProjectLib(old, staleBase)).toEqual({ ok: false, message: CONFLICT });
    expect(await refreshProjectLib(old, "x")).toEqual({ ok: false, message: CONFLICT });
    fake.db.tables.profiles[0].phase = "basics";
    expect(await refreshProjectLib(old, cur())).toEqual({ ok: false, message: NOT_IN_DEVELOPMENT });
    currentUser = null;
    expect(await refreshProjectLib(old, staleBase)).toEqual({ ok: false, message: SESSION_EXPIRED });
    // 書きかけは古い lib/ のまま（条件つきの UPDATE が0行に当たっただけ）
    expect(fake.db.tables.projects[0].files).toEqual(old);
    expect(fake.db.tables.project_versions).toHaveLength(0);
  });

  test("もう新しくても、古い base なら断る（別の画面の書きかけを古いと言わない）", async () => {
    const old = await oldShiftProject();
    const first = await refreshProjectLib(old, cur());
    if (!first.ok) throw new Error(first.message);
    expect(await refreshProjectLib(first.files, "2026-01-01T00:00:00.000Z")).toEqual({ ok: false, message: CONFLICT });
  });

  test("今日の保存の数に入る（上限なら断る）", async () => {
    const old = await oldShiftProject();
    const [p] = fake.db.tables.projects;
    for (let i = 0; i < 200; i++) {
      fake.db.tables.project_versions.push({
        id: `v${i}`,
        project_id: p.id,
        user_id: "user-1",
        files: {},
        note: "",
        created_at: new Date().toISOString(),
      });
    }
    expect(await refreshProjectLib(old, cur())).toEqual({ ok: false, message: DAILY_LIMIT });
    expect(fake.db.tables.projects[0].files).toEqual(old);
  });
});

describe("失敗の記録（error_logs）", () => {
  test("自動保存の DB の失敗は、学習者・種類・コードと文だけを記録する（中身は入れない）", async () => {
    const { updatedAt } = await created();
    fake.db.failOn = { table: "projects", op: "update" };
    const r = await saveProjectDraft({ "index.html": "ひみつのコード" }, updatedAt);
    expect(r).toEqual({ ok: false, message: "保存できませんでした。時間をおいてもう一度お試しください" });
    expect(logError).toHaveBeenCalledWith("user-1", "project_save", "XX000 boom");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("ひみつのコード");
  });

  test("版を足せなかったときも記録する", async () => {
    await created();
    fake.db.failOn = { table: "project_versions", op: "insert" };
    expect((await saveProjectVersion(FILES, "", cur())).ok).toBe(false);
    expect(logError).toHaveBeenCalledWith("user-1", "project_save", "XX000 boom");
  });

  test("公開の書きこみの失敗は project_publish として記録する", async () => {
    await created();
    fake.db.failOn = { table: "projects", op: "update", who: "admin" };
    expect((await publishProject(FILES, cur())).ok).toBe(false);
    expect(logError).toHaveBeenCalledWith("user-1", "project_publish", "XX000 boom");
  });

  test("例外で終わったときも、学習者と例外の名前・文を記録する", async () => {
    await created();
    fake.db.failOn = { table: "projects", op: "update" };
    expect((await saveProjectVersion(FILES, "", cur())).ok).toBe(false);
    expect(logError).toHaveBeenCalledWith("user-1", "project_save", expect.stringMatching(/^Error: projects update: XX000/));
    logError.mockClear();
    fake.db.failOn = { table: "projects", op: "update", who: "admin" };
    expect((await unpublishProject()).ok).toBe(false);
    expect(logError).toHaveBeenCalledWith("user-1", "project_publish", "XX000 boom");
  });

  test("うまくいったとき・断っただけのときは記録しない", async () => {
    const { updatedAt } = await created();
    await saveProjectDraft(FILES, updatedAt);
    await saveProjectDraft(FILES, updatedAt);
    expect(logError).not.toHaveBeenCalled();
  });
});
