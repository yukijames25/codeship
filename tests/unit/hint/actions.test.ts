import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { HintInput, PhaseConsultInput } from "@/lib/hint/prompt";
import type { HintOutcome } from "@/lib/hint/client";

vi.mock("server-only", () => ({}));

type Row = Record<string, unknown>;
type Result = { data: unknown; error: unknown; count?: number | null };

/** テーブルの行を持ち、eq / gte / order / limit を本当に当てる Supabase の偽物。user と admin で同じ行を見る。 */
function fakeDb() {
  const tables: Record<string, Row[]> = {
    profiles: [],
    projects: [],
    ai_conversations: [],
    ai_messages: [],
  };
  const failInsert = new Set<string>();
  /** 行ごとに insert を失敗させる（例: assistant の行だけ） */
  const failInsertWhen: { fn: ((table: string, row: Row) => boolean) | null } = { fn: null };
  /** これが入っていれば、そのテーブルの読み取りを失敗させる */
  const failRead = new Set<string>();
  let seq = 0;

  function client(name: "user" | "admin") {
    const inserts: { table: string; row: Row }[] = [];
    const from = (table: string) => {
      const filters: ((r: Row) => boolean)[] = [];
      let order: { col: string; asc: boolean } | null = null;
      let limit: number | null = null;
      let head = false;
      const run = (): Result => {
        if (failRead.has(table)) return { data: null, error: { code: "XX000", message: "read fail" }, count: null };
        let rows = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
        if (order) {
          const { col, asc } = order;
          rows = [...rows].sort((a, b) => String(a[col]).localeCompare(String(b[col])) * (asc ? 1 : -1));
        }
        if (limit !== null) rows = rows.slice(0, limit);
        return head ? { data: null, error: null, count: rows.length } : { data: rows, error: null };
      };
      const b: Record<string, unknown> = {};
      b.select = (_cols?: string, opts?: { head?: boolean }) => {
        head = Boolean(opts?.head);
        return b;
      };
      b.eq = (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return b;
      };
      b.is = (col: string, val: null) => {
        filters.push((r) => (r[col] ?? null) === val);
        return b;
      };
      b.not = (col: string, op: string, val: null) => {
        if (op !== "is") throw new Error(`not(${op}) is not faked`);
        filters.push((r) => (r[col] ?? null) !== val);
        return b;
      };
      b.gte = (col: string, val: string) => {
        filters.push((r) => String(r[col]) >= val);
        return b;
      };
      b.order = (col: string, opts?: { ascending?: boolean }) => {
        order = { col, asc: opts?.ascending ?? true };
        return b;
      };
      b.limit = (n: number) => {
        limit = n;
        return b;
      };
      b.returns = () => b;
      const one = () => {
        const r = run();
        if (r.error) return Promise.resolve({ data: null, error: r.error });
        const rows = r.data as Row[];
        return Promise.resolve({ data: rows[0] ?? null, error: null });
      };
      b.maybeSingle = one;
      b.single = one;
      b.then = (res: (r: Result) => unknown, rej: (e: unknown) => unknown) =>
        Promise.resolve(run()).then(res, rej);
      b.insert = (input: Row) => {
        const row: Row = {
          // 本物と同じく UUID（conversationId は UUID でないと断られる）
          id: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`,
          created_at: new Date().toISOString(),
          rejected: false,
          model: null,
          ...input,
        };
        const fail = failInsert.has(table) || Boolean(failInsertWhen.fn?.(table, row));
        inserts.push({ table, row });
        if (!fail) (tables[table] ??= []).push(row);
        const result: Result = fail
          ? { data: null, error: { code: "XX000", message: "fail" } }
          : { data: { id: row.id }, error: null };
        const ins: Record<string, unknown> = {};
        ins.select = () => ins;
        ins.single = () => Promise.resolve(result);
        ins.then = (res: (r: Result) => unknown, rej: (e: unknown) => unknown) =>
          Promise.resolve({ data: null, error: result.error }).then(res, rej);
        return ins;
      };
      return b;
    };
    return { name, inserts, client: { from } };
  }
  return { tables, failInsert, failInsertWhen, failRead, user: client("user"), admin: client("admin") };
}

let db = fakeDb();

const createSupabaseServerClient = vi.fn(async () => db.user.client);
const createSupabaseAdminClient = vi.fn(() => db.admin.client);
const getUserIdOrNull = vi.fn<() => Promise<string | null>>(async () => "user-1");
const requestHint = vi.fn<(input: HintInput) => Promise<HintOutcome>>();
const requestPhaseConsult = vi.fn<(input: PhaseConsultInput) => Promise<HintOutcome>>();

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient }));
vi.mock("@/lib/auth", () => ({ getUserIdOrNull }));
vi.mock("@/lib/hint/client", () => ({ requestHint, requestPhaseConsult }));
const logError = vi.fn(async () => {});
vi.mock("@/lib/error-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/error-log")>()),
  logError,
}));
vi.mock("@/lib/content/phase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/content/phase")>();
  return { ...actual, loadLearnedScope: () => ({ basics: ["HTML"], development: ["Supabase"] }) };
});

// 相談を送る本体（/api/hint から呼ぶ）と、読み出しの Server Action
const { askHint } = await import("@/lib/hint/ask");
const { loadHintConversation, hintRemaining } = await import("@/app/development/project/hint-actions");

const NOT_IN_DEVELOPMENT = "先に開発期へ進んでください";
const SESSION_EXPIRED = "ログインが切れました。もう一度ログインしてください";
const NO_PROJECT = "先にプロジェクトを作ってください";
const TOO_LONG = "質問は1000文字までです";
const DAILY_LIMIT = "今日の相談は30回までです。明日またどうぞ";
const NOT_FOUND = "その相談が見つかりません";
const AI_UNAVAILABLE = "いまは AI に相談できません。少し待ってからもう一度どうぞ";
const AI_BUSY = "AI が混んでいます。1 分ほど待ってからもう一度どうぞ";
const AI_DAY_EXHAUSTED = "今日は AI の無料枠を使い切りました。明日また使えます。急ぐときはメンターに聞いてください";
const CODE_ONLY = "ヒントにできませんでした。聞き方を変えてみてください";
const AI_TIMEOUT = "AI の返事に時間がかかりすぎました。少し待ってからもう一度どうぞ";

const CONV = "11111111-1111-4111-8111-111111111111";
const OTHER_CONV = "22222222-2222-4222-8222-222222222222";
const HINT = "「addEventListener」で調べてみましょう。";
const CONSULT = "いちばん困っている人は誰ですか？";
const PHASE_CONV = "33333333-3333-4333-8333-333333333333";
const PHASE_LOCKED = "先に前の段階のレビューを受けましょう";
const BAD_REQUEST = "相談の形が正しくありません。ページを読みこみ直してください";
const CODEY = ["```js", "a();", "b();", "c();", "d();", "e();", "```"].join("\n");

/** 2026-12-09 12:00 JST */
const NOON_JST = new Date("2026-12-09T03:00:00.000Z");

function seedMessages(n: number, at: string, extra: Partial<Row> = {}) {
  for (let i = 0; i < n; i++) {
    db.tables.ai_messages.push({
      id: `seed-${db.tables.ai_messages.length}`,
      conversation_id: CONV,
      user_id: "user-1",
      role: "user",
      body: `質問${i}`,
      rejected: false,
      created_at: at,
      ...extra,
    });
  }
}

function ask(question = "ボタンを押しても何も起きません", conversationId: string | null = null) {
  return askHint({ question, openPath: "main.js", conversationId });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON_JST);
  db = fakeDb();
  db.tables.profiles.push({ id: "user-1", phase: "development" });
  db.tables.projects.push({
    id: "project-1",
    user_id: "user-1",
    app_no: 1,
    name: "",
    files: { "index.html": "<p>x</p>", "main.js": "let a = 1;" },
    public_id: null,
    published_version_id: null,
    updated_at: "2026-12-09T00:00:00.000Z",
  });
  db.tables.ai_conversations.push(
    { id: CONV, user_id: "user-1", project_id: "project-1", kind: "hint", created_at: "2026-12-09T00:00:00.000Z" },
    { id: OTHER_CONV, user_id: "user-2", project_id: "project-2", kind: "hint", created_at: "2026-12-09T00:00:00.000Z" },
  );
  getUserIdOrNull.mockResolvedValue("user-1");
  requestHint.mockResolvedValue({ ok: true, text: HINT, rejected: [], model: "test-model" });
  requestPhaseConsult.mockResolvedValue({ ok: true, text: CONSULT, rejected: [], model: "test-model" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

describe("askHint: 断る", () => {
  test("ログインしていなければ断る", async () => {
    getUserIdOrNull.mockResolvedValue(null);
    expect(await ask()).toEqual({ ok: false, message: SESSION_EXPIRED });
    expect(requestHint).not.toHaveBeenCalled();
  });

  test("基礎期は断る（何も書かず、AI も呼ばない）", async () => {
    db.tables.profiles[0].phase = "basics";
    expect(await ask()).toEqual({ ok: false, message: NOT_IN_DEVELOPMENT });
    expect(db.admin.inserts).toHaveLength(0);
    expect(requestHint).not.toHaveBeenCalled();
  });

  test("プロジェクトが無ければ断る", async () => {
    db.tables.projects = [];
    expect(await ask()).toEqual({ ok: false, message: NO_PROJECT });
    expect(db.admin.inserts).toHaveLength(0);
  });

  test("1000 文字を超える質問は、保存する前に断る", async () => {
    expect(await ask("あ".repeat(1001))).toEqual({ ok: false, message: TOO_LONG });
    expect(db.admin.inserts).toHaveLength(0);
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
    expect(requestHint).not.toHaveBeenCalled();
  });

  test("1000 文字ちょうど（絵文字はひと文字）なら受け付ける", async () => {
    const r = await ask("😀".repeat(1000));
    expect(r.ok).toBe(true);
  });

  test("空の質問は断る", async () => {
    expect((await ask("   ")).ok).toBe(false);
    expect(db.admin.inserts).toHaveLength(0);
  });

  test("他人の conversationId は断る（何も書かない）", async () => {
    expect(await ask("質問", OTHER_CONV)).toEqual({ ok: false, message: NOT_FOUND });
    expect(db.admin.inserts).toHaveLength(0);
    expect(requestHint).not.toHaveBeenCalled();
  });

  test("UUID でない conversationId は断る", async () => {
    expect(await ask("質問", "not-a-uuid")).toEqual({ ok: false, message: NOT_FOUND });
  });

  test("管理用クライアントが作れなければ、何も書かず AI も呼ばない", async () => {
    createSupabaseAdminClient.mockImplementationOnce(() => {
      throw new Error("no env");
    });
    const r = await ask();
    expect(r.ok).toBe(false);
    expect(db.tables.ai_messages).toHaveLength(0);
    expect(requestHint).not.toHaveBeenCalled();
  });
});

describe("askHint: 回数", () => {
  test("30 回目までは聞け、31 回目は断る", async () => {
    seedMessages(29, "2026-12-09T01:00:00.000Z");
    const r30 = await ask();
    expect(r30).toMatchObject({ ok: true, remaining: 0 });
    const r31 = await ask();
    expect(r31).toEqual({ ok: false, message: DAILY_LIMIT, remaining: 0 });
    expect(requestHint).toHaveBeenCalledTimes(1);
  });

  test("作り直し（弾いた応答）は数えない", async () => {
    seedMessages(29, "2026-12-09T01:00:00.000Z");
    seedMessages(20, "2026-12-09T01:00:01.000Z", { role: "assistant", rejected: true, body: CODEY });
    requestHint.mockResolvedValueOnce({ ok: true, text: HINT, rejected: [CODEY], model: "test-model" });
    expect(await ask()).toMatchObject({ ok: true, remaining: 0 });
    expect(await hintRemaining()).toBe(0);
    expect((await ask()).ok).toBe(false);
  });

  test("日本時間の 0 時で切りかわる", async () => {
    // 2026-12-09 23:59 JST に 30 回
    seedMessages(30, "2026-12-09T14:59:00.000Z");
    vi.setSystemTime(new Date("2026-12-09T14:59:30.000Z"));
    expect(await ask()).toEqual({ ok: false, message: DAILY_LIMIT, remaining: 0 });
    expect(await hintRemaining()).toBe(0);
    // 2026-12-10 00:00 JST
    vi.setSystemTime(new Date("2026-12-09T15:00:00.000Z"));
    expect(await hintRemaining()).toBe(30);
    expect(await ask()).toMatchObject({ ok: true, remaining: 29 });
  });

  test("UTC の 0 時では切りかわらない", async () => {
    // 2026-12-10 08:00 JST に 30 回 → UTC では 12-09 23:00、UTC の 12-10 00:00 = 09:00 JST
    seedMessages(30, "2026-12-09T23:00:00.000Z");
    vi.setSystemTime(new Date("2026-12-10T00:00:01.000Z"));
    expect((await ask()).ok).toBe(false);
  });

  test("他の学習者の質問は数えない", async () => {
    seedMessages(30, "2026-12-09T01:00:00.000Z", { user_id: "user-2", conversation_id: OTHER_CONV });
    expect(await hintRemaining()).toBe(30);
    expect((await ask()).ok).toBe(true);
  });
});

describe("askHint: 保存と AI", () => {
  test("新しい会話を作り、質問と答えを管理用クライアントで保存する", async () => {
    const r = await ask();
    expect(r).toEqual({ ok: true, conversationId: expect.any(String), answer: HINT, remaining: 29 });
    if (!r.ok) throw new Error();
    expect(db.user.inserts).toHaveLength(0);
    expect(db.admin.inserts.map((i) => i.table)).toEqual(["ai_conversations", "ai_messages", "ai_messages"]);
    expect(db.admin.inserts[0].row).toMatchObject({ user_id: "user-1", project_id: "project-1", kind: "hint" });
    const msgs = db.tables.ai_messages.filter((m) => m.conversation_id === r.conversationId);
    expect(msgs.map((m) => [m.role, m.body, m.rejected])).toEqual([
      ["user", "ボタンを押しても何も起きません", false],
      ["assistant", HINT, false],
    ]);
    expect(msgs[1].model).toBe("test-model");
    expect(requestHint).toHaveBeenCalledWith(
      expect.objectContaining({
        question: "ボタンを押しても何も起きません",
        files: { "index.html": "<p>x</p>", "main.js": "let a = 1;" },
        openPath: "main.js",
        history: [],
        learnedScope: "基礎期: HTML\n開発期: Supabase",
      }),
    );
  });

  test("自分の会話を続ける。履歴に弾いた応答は入れない", async () => {
    db.tables.ai_messages.push(
      { id: "m1", conversation_id: CONV, user_id: "user-1", role: "user", body: "q1", rejected: false, created_at: "2026-12-09T01:00:00.000Z" },
      { id: "m2", conversation_id: CONV, user_id: "user-1", role: "assistant", body: CODEY, rejected: true, created_at: "2026-12-09T01:00:01.000Z" },
      { id: "m3", conversation_id: CONV, user_id: "user-1", role: "assistant", body: "a1", rejected: false, created_at: "2026-12-09T01:00:02.000Z" },
    );
    const r = await ask("q2", CONV);
    expect(r).toMatchObject({ ok: true, conversationId: CONV });
    expect(requestHint.mock.calls[0][0].history).toEqual([
      { role: "user", body: "q1" },
      { role: "assistant", body: "a1" },
    ]);
    expect(db.admin.inserts.map((i) => i.table)).not.toContain("ai_conversations");
  });

  test("履歴は直前の 6 件まで", async () => {
    for (let i = 0; i < 10; i++) {
      db.tables.ai_messages.push({
        id: `h${i}`,
        conversation_id: CONV,
        user_id: "user-1",
        role: i % 2 === 0 ? "user" : "assistant",
        body: `b${i}`,
        rejected: false,
        created_at: `2026-12-09T01:00:${String(i).padStart(2, "0")}.000Z`,
      });
    }
    await ask("q", CONV);
    expect(requestHint.mock.calls[0][0].history.map((h) => h.body)).toEqual(["b4", "b5", "b6", "b7", "b8", "b9"]);
  });

  test("弾いた応答も rejected = true で保存する", async () => {
    requestHint.mockResolvedValueOnce({ ok: true, text: HINT, rejected: [CODEY], model: "test-model" });
    const r = await ask();
    expect(r).toMatchObject({ ok: true, answer: HINT });
    const assistant = db.tables.ai_messages.filter((m) => m.role === "assistant");
    expect(assistant.map((m) => [m.body, m.rejected])).toEqual([
      [CODEY, true],
      [HINT, false],
    ]);
  });

  test("作り直しても弾かれたら定型文を返し、2 つとも rejected で保存する", async () => {
    requestHint.mockResolvedValueOnce({ ok: false, reason: "code_only", rejected: [CODEY, CODEY + "x"] });
    const r = await ask();
    expect(r).toEqual({ ok: false, message: CODE_ONLY, remaining: 29, conversationId: expect.any(String) });
    const assistant = db.tables.ai_messages.filter((m) => m.role === "assistant");
    expect(assistant.map((m) => m.rejected)).toEqual([true, true]);
    expect(assistant.every((m) => typeof m.model === "string")).toBe(true);
  });

  test("1 分の枠にかかったら、1 分ほど待つように伝える（質問は数える）", async () => {
    requestHint.mockResolvedValueOnce({ ok: false, reason: "rate_limited", scope: "minute", rejected: [] });
    const r = await ask();
    expect(r).toEqual({ ok: false, message: AI_BUSY, remaining: 29, conversationId: expect.any(String) });
    expect(await hintRemaining()).toBe(29);
  });

  test("1 日の枠を使い切ったら、明日また使えることとメンターに聞けることを伝える", async () => {
    requestHint.mockResolvedValueOnce({ ok: false, reason: "rate_limited", scope: "day", rejected: [] });
    const r = await ask();
    expect(r).toEqual({ ok: false, message: AI_DAY_EXHAUSTED, remaining: 29, conversationId: expect.any(String) });
  });

  test.each(["error", "no_key"] as const)(
    "AI が使えない（%s）ときは ok:false で返し、質問は保存して数える",
    async (reason) => {
      requestHint.mockResolvedValueOnce({ ok: false, reason, rejected: [] });
      const r = await ask();
      expect(r).toEqual({ ok: false, message: AI_UNAVAILABLE, remaining: 29, conversationId: expect.any(String) });
      expect(db.tables.ai_messages.map((m) => m.role)).toEqual(["user"]);
      expect(await hintRemaining()).toBe(29);
    },
  );

  test("AI の呼び出しが例外を投げても、例外にならず ok:false と会話・残りの回数を返す", async () => {
    requestHint.mockRejectedValueOnce(new Error("boom"));
    const r = await ask();
    expect(r).toEqual({ ok: false, message: AI_UNAVAILABLE, remaining: 29, conversationId: expect.any(String) });
    if (r.ok) throw new Error();
    // 次の質問は同じ会話に続けられる
    expect(await ask("つづき", r.conversationId!)).toMatchObject({ ok: true, conversationId: r.conversationId });
  });

  test("AI が時間切れなら ok:false と時間切れの文・会話・残りの回数を返し、弾いた応答は保存する", async () => {
    requestHint.mockResolvedValueOnce({ ok: false, reason: "timeout", rejected: [CODEY] });
    const r = await ask();
    expect(r).toEqual({ ok: false, message: AI_TIMEOUT, remaining: 29, conversationId: expect.any(String) });
    const assistant = db.tables.ai_messages.filter((m) => m.role === "assistant");
    expect(assistant.map((m) => [m.body, m.rejected])).toEqual([[CODEY, true]]);
  });

  test("答えを保存できなくても、答えは返し、例外にしない", async () => {
    db.failInsertWhen.fn = (table, row) => table === "ai_messages" && row.role === "assistant";
    requestHint.mockResolvedValueOnce({ ok: true, text: HINT, rejected: [CODEY], model: "test-model" });
    const r = await ask();
    expect(r).toEqual({ ok: true, conversationId: expect.any(String), answer: HINT, remaining: 29 });
    // 2 件とも保存を試みた（1 件目の失敗で止めない）
    expect(db.admin.inserts.filter((i) => i.row.role === "assistant")).toHaveLength(2);
    expect(db.tables.ai_messages.map((m) => m.role)).toEqual(["user"]);
    expect(console.error).toHaveBeenCalledWith("askHint answer insert failed", "XX000", "fail");
  });

  test("質問を保存できなければ AI を呼ばない", async () => {
    db.failInsert.add("ai_messages");
    const r = await ask();
    expect(r.ok).toBe(false);
    expect(requestHint).not.toHaveBeenCalled();
  });

  test("長すぎる openPath は開いていないとして扱う", async () => {
    await askHint({ question: "q", openPath: "a".repeat(500), conversationId: null });
    expect(requestHint.mock.calls[0][0].openPath).toBeNull();
  });
});

describe("askHint: 企画などの相談（phase 付き）", () => {
  function askPhase(phase: unknown, question = "作るものをどう絞ればいい？", conversationId: string | null = null) {
    return askHint({ question, openPath: null, conversationId, phase });
  }

  beforeEach(() => {
    db.tables.ai_conversations.push({
      id: PHASE_CONV,
      user_id: "user-1",
      project_id: null,
      kind: "hint",
      created_at: "2026-12-09T00:00:00.000Z",
    });
    db.tables.phase_artifacts = [
      { id: "a1", user_id: "user-1", app_no: 1, phase: "plan", body: "# 企画 古い版", created_at: "2026-12-08T00:00:00.000Z" },
      { id: "a2", user_id: "user-1", app_no: 1, phase: "plan", body: "# 企画 新しい版", created_at: "2026-12-09T00:00:00.000Z" },
      { id: "a3", user_id: "user-2", app_no: 1, phase: "plan", body: "ほかの人", created_at: "2026-12-09T01:00:00.000Z" },
    ];
    db.tables.artifact_reviews = [];
  });

  test("プロジェクトが無くても相談でき、会話は project_id = null で作る", async () => {
    db.tables.projects = [];
    const r = await askPhase("plan");
    expect(r).toEqual({ ok: true, conversationId: expect.any(String), answer: CONSULT, remaining: 29 });
    expect(db.admin.inserts[0]).toMatchObject({
      table: "ai_conversations",
      row: { user_id: "user-1", project_id: null, kind: "hint" },
    });
    expect(requestHint).not.toHaveBeenCalled();
    const input = requestPhaseConsult.mock.calls[0][0];
    expect(input).toMatchObject({
      question: "作るものをどう絞ればいい？",
      draft: "# 企画 新しい版",
      history: [],
      learnedScope: "基礎期: HTML\n開発期: Supabase",
      remainingDays: "未設定",
    });
    expect(input.phase.title).toBe("企画");
    expect(input.phase.purpose).not.toBe("");
    expect(input.phase.criteria.length).toBeGreaterThan(0);
  });

  test("目標日があれば残り日数を渡す", async () => {
    db.tables.profiles[0].target_end_date = "2026-12-21";
    await askPhase("plan");
    expect(requestPhaseConsult.mock.calls[0][0].remainingDays).toBe("残り 12 日");
  });

  test("まだ保存していなければ draft は null", async () => {
    db.tables.phase_artifacts = [];
    await askPhase("plan");
    expect(requestPhaseConsult.mock.calls[0][0].draft).toBeNull();
  });

  test("まだ開いていない段階では断る（何も書かず、AI も呼ばない）", async () => {
    expect(await askPhase("requirements")).toEqual({ ok: false, message: PHASE_LOCKED });
    expect(db.admin.inserts).toHaveLength(0);
    expect(requestPhaseConsult).not.toHaveBeenCalled();
    // 企画のレビューを受けると、要件定義でも相談できる
    db.tables.artifact_reviews.push({
      id: "r1", user_id: "user-1", app_no: 1, artifact_id: "a2", phase: "plan", status: "ok", created_at: "2026-12-09T02:00:00.000Z",
    });
    expect((await askPhase("requirements")).ok).toBe(true);
    expect(requestPhaseConsult.mock.calls[0][0].draft).toBeNull();
  });

  test.each(["retro", "nope", 3, ""])("相談できない段階（%s）は断る", async (phase) => {
    expect(await askPhase(phase)).toEqual({ ok: false, message: BAD_REQUEST });
    expect(db.admin.inserts).toHaveLength(0);
    expect(requestPhaseConsult).not.toHaveBeenCalled();
  });

  test("自分の企画の会話を続ける", async () => {
    db.tables.ai_messages.push(
      { id: "p1", conversation_id: PHASE_CONV, user_id: "user-1", role: "user", body: "q1", rejected: false, created_at: "2026-12-09T01:00:00.000Z" },
      { id: "p2", conversation_id: PHASE_CONV, user_id: "user-1", role: "assistant", body: "a1", rejected: false, created_at: "2026-12-09T01:00:01.000Z" },
    );
    const r = await askPhase("plan", "q2", PHASE_CONV);
    expect(r).toMatchObject({ ok: true, conversationId: PHASE_CONV });
    expect(requestPhaseConsult.mock.calls[0][0].history).toEqual([
      { role: "user", body: "q1" },
      { role: "assistant", body: "a1" },
    ]);
  });

  test("企画の相談で実装の会話を続けない。実装の相談で企画の会話も続けない", async () => {
    expect(await askPhase("plan", "q", CONV)).toEqual({ ok: false, message: NOT_FOUND });
    expect(await ask("q", PHASE_CONV)).toEqual({ ok: false, message: NOT_FOUND });
    expect(db.admin.inserts).toHaveLength(0);
  });

  test("回数は実装の相談と同じ 1 日 30 回を分け合う", async () => {
    seedMessages(29, "2026-12-09T01:00:00.000Z");
    expect(await askPhase("plan")).toMatchObject({ ok: true, remaining: 0 });
    expect(await ask()).toEqual({ ok: false, message: DAILY_LIMIT, remaining: 0 });
    expect(await askPhase("plan")).toEqual({ ok: false, message: DAILY_LIMIT, remaining: 0 });
  });

  test("弾いた応答も rejected = true で保存する", async () => {
    requestPhaseConsult.mockResolvedValueOnce({ ok: false, reason: "code_only", rejected: [CODEY, CODEY] });
    const r = await askPhase("plan");
    expect(r).toEqual({ ok: false, message: CODE_ONLY, remaining: 29, conversationId: expect.any(String) });
    expect(db.tables.ai_messages.filter((m) => m.role === "assistant").map((m) => m.rejected)).toEqual([true, true]);
  });
});

describe("loadHintConversation: 相談の種類", () => {
  beforeEach(() => {
    db.tables.ai_conversations.push({
      id: PHASE_CONV,
      user_id: "user-1",
      project_id: null,
      kind: "hint",
      created_at: "2026-12-09T00:00:00.000Z",
    });
  });

  test("企画の画面では企画の会話だけ、実装の画面では実装の会話だけを読む", async () => {
    expect((await loadHintConversation(PHASE_CONV, "plan")).ok).toBe(true);
    expect(await loadHintConversation(CONV, "plan")).toEqual({ ok: false, message: NOT_FOUND });
    expect((await loadHintConversation(CONV)).ok).toBe(true);
    expect(await loadHintConversation(PHASE_CONV)).toEqual({ ok: false, message: NOT_FOUND });
  });
});

describe("loadHintConversation", () => {
  test("他人の会話は断る", async () => {
    db.tables.ai_messages.push({
      id: "x", conversation_id: OTHER_CONV, user_id: "user-2", role: "user", body: "秘密", rejected: false, created_at: "2026-12-09T01:00:00.000Z",
    });
    expect(await loadHintConversation(OTHER_CONV)).toEqual({ ok: false, message: NOT_FOUND });
  });

  test("ログインしていなければ断る", async () => {
    getUserIdOrNull.mockResolvedValue(null);
    expect(await loadHintConversation(CONV)).toEqual({ ok: false, message: SESSION_EXPIRED });
  });

  test("自分の会話の最新 40 件を古い順に返し、弾いた応答は出さない", async () => {
    for (let i = 0; i < 45; i++) {
      db.tables.ai_messages.push({
        id: `m${i}`,
        conversation_id: CONV,
        user_id: "user-1",
        role: i % 2 === 0 ? "user" : "assistant",
        body: `b${i}`,
        rejected: false,
        created_at: `2026-12-09T01:${String(i).padStart(2, "0")}:00.000Z`,
      });
    }
    db.tables.ai_messages.push({
      id: "rej", conversation_id: CONV, user_id: "user-1", role: "assistant", body: CODEY, rejected: true, created_at: "2026-12-09T02:00:00.000Z",
    });
    const r = await loadHintConversation(CONV);
    if (!r.ok) throw new Error(r.message);
    expect(r.messages).toHaveLength(40);
    expect(r.messages[0].id).toBe("m5");
    expect(r.messages[39].id).toBe("m44");
    expect(r.messages.some((m) => m.body === CODEY)).toBe(false);
  });
});

describe("hintRemaining", () => {
  test("ログインしていなければ null（分からない）", async () => {
    getUserIdOrNull.mockResolvedValue(null);
    expect(await hintRemaining()).toBeNull();
  });

  test("読めなければ 0 ではなく null（分からない）", async () => {
    db.failRead.add("ai_messages");
    expect(await hintRemaining()).toBeNull();
  });

  test("今日の質問の数を引く", async () => {
    seedMessages(3, "2026-12-09T01:00:00.000Z");
    seedMessages(5, "2026-12-08T01:00:00.000Z");
    expect(await hintRemaining()).toBe(27);
  });
});

describe("askHint: 失敗の記録（error_logs）", () => {
  test("AI が使えなかった理由を記録する（1 日の枠なら day も）。質問の文は入れない", async () => {
    requestHint.mockResolvedValueOnce({ ok: false, reason: "rate_limited", scope: "day", rejected: [] });
    await ask("ひみつの質問");
    expect(logError).toHaveBeenCalledWith("user-1", "hint", "rate_limited (day)");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("ひみつの質問");
  });

  test("コードだけで弾いたとき（code_only）は失敗ではないので記録しない", async () => {
    requestHint.mockResolvedValueOnce({ ok: false, reason: "code_only", rejected: [CODEY] });
    await ask();
    expect(logError).not.toHaveBeenCalled();
  });

  test("AI の呼び出しが例外なら、その名前と文を 1 回だけ記録する", async () => {
    requestHint.mockRejectedValueOnce(new TypeError("fetch failed"));
    await ask();
    expect(logError.mock.calls).toEqual([["user-1", "hint", "TypeError: fetch failed"]]);
  });

  test("質問を保存できなかったら記録する", async () => {
    db.failInsert.add("ai_messages");
    await ask();
    expect(logError).toHaveBeenCalledWith("user-1", "hint", "XX000 fail");
  });

  test("会話を作れなかったときも記録する", async () => {
    db.failInsert.add("ai_conversations");
    await ask();
    expect(logError).toHaveBeenCalledWith("user-1", "hint", "XX000 fail");
  });

  test("例外で終わったときも学習者を付けて記録する", async () => {
    db.failRead.add("projects");
    const r = await ask();
    expect(r.ok).toBe(false);
    expect(logError).toHaveBeenCalledWith("user-1", "hint", expect.stringMatching(/^Error: /));
  });

  test("答えられたときは記録しない", async () => {
    await ask();
    expect(logError).not.toHaveBeenCalled();
  });
});
