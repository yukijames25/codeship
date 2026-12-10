import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ArtifactRow, ReviewRow } from "@/lib/development";
import type { ReviewOutcome } from "@/lib/review/client";

vi.mock("server-only", () => ({}));

type Result = { data: unknown; error: unknown };

/** テーブルごとの返り値を持つ、Supabase クエリビルダーの偽物。 */
function fakeClient() {
  const state = {
    tables: {} as Record<string, unknown[]>,
    singles: {} as Record<string, unknown>,
    insertResult: { data: { id: "new-artifact" }, error: null } as Result,
    inserts: [] as { table: string; row: unknown }[],
    filters: [] as { table: string; method: string; args: unknown[] }[],
  };
  const from = vi.fn((table: string) => {
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "eq", "gte", "order", "limit"]) {
      builder[method] = (...args: unknown[]) => {
        state.filters.push({ table, method, args });
        return builder;
      };
    }
    builder.single = () => Promise.resolve({ data: state.singles[table] ?? null, error: null });
    builder.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve({ data: state.tables[table] ?? [], error: null }).then(resolve, reject);
    builder.insert = (row: unknown) => {
      state.inserts.push({ table, row });
      const ins: Record<string, unknown> = {};
      ins.select = () => ins;
      ins.single = () => Promise.resolve(state.insertResult);
      ins.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve({ data: null, error: state.insertResult.error }).then(resolve, reject);
      return ins;
    };
    return builder;
  });
  const rpc = vi.fn(async () => ({ data: null, error: null }));
  return { state, client: { from, rpc } };
}

let user = fakeClient();
let admin = fakeClient();

const createSupabaseServerClient = vi.fn(async () => user.client);
const createSupabaseAdminClient = vi.fn(() => admin.client);
const getUserIdOrNull = vi.fn<() => Promise<string | null>>(async () => "user-1");
const revalidatePath = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const requestReview = vi.fn<(...args: unknown[]) => Promise<ReviewOutcome>>();

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient }));
vi.mock("@/lib/auth", () => ({ getUserIdOrNull }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/review/client", () => ({ requestReview }));
const logError = vi.fn(async () => {});
vi.mock("@/lib/error-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/error-log")>()),
  logError,
}));
vi.mock("@/lib/content/phase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/content/phase")>();
  const titles = {
    plan: "企画",
    requirements: "要件定義",
    design: "設計",
    tasks: "タスク分解",
    retro: "振り返り",
  } as const;
  return {
    ...actual,
    getPhase: (id: keyof typeof titles) => ({
      id,
      order: actual.PHASE_IDS.indexOf(id) + 1,
      title: titles[id],
      purpose: `${titles[id]}の目的`,
      guide: "案内",
      template: "ひな形",
      criteria: [{ id: "c1", title: "基準", looks_for: "見る", good_example: "良", bad_example: "悪" }],
    }),
    loadLearnedScope: () => ({ basics: ["HTML"], development: ["Supabase"] }),
  };
});

const { enterDevelopment, saveArtifact, reviewArtifact } = await import("@/app/development/actions");

const SESSION_EXPIRED = "ログインが切れました。もう一度ログインしてください";
const NOT_FOUND = "ページが見つかりません";
const LOCKED = "前のフェーズのレビューを先に受けましょう";
const NOT_IN_DEVELOPMENT = "先に開発期へ進んでください";
const REVIEW_SAVE_FAILED = "AI のレビューを保存できませんでした。時間をおいてもう一度お試しください";

function art(id: string, phase: ArtifactRow["phase"], created_at: string, body = "本文"): ArtifactRow {
  return { id, phase, body, created_at };
}
function rev(id: string, artifact_id: string, phase: ReviewRow["phase"], created_at: string): ReviewRow {
  return { id, artifact_id, phase, status: "ok", result: { criteria: [], summary: "よい" }, model: "m", created_at };
}

const okResult = {
  criteria: [{ id: "c1", verdict: "ok" as const, reason: "よいです" }],
  summary: "よく書けています",
};

beforeEach(() => {
  vi.clearAllMocks();
  user = fakeClient();
  admin = fakeClient();
  getUserIdOrNull.mockResolvedValue("user-1");
  requestReview.mockResolvedValue({ status: "ok", result: okResult, model: "test-model" });
  user.state.singles.profiles = { target_end_date: null, phase: "development" };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("共通", () => {
  test("ログインしていなければ断る", async () => {
    getUserIdOrNull.mockResolvedValue(null);
    expect(await saveArtifact("plan", "本文")).toEqual({ ok: false, message: SESSION_EXPIRED });
    expect(await reviewArtifact("plan")).toEqual({ ok: false, message: SESSION_EXPIRED });
    expect(await enterDevelopment()).toEqual({ ok: false, message: SESSION_EXPIRED });
    expect(user.state.inserts).toHaveLength(0);
    expect(user.client.rpc).not.toHaveBeenCalled();
    expect(requestReview).not.toHaveBeenCalled();
  });

  test("開発期に進んでいなければ保存もレビューもしない", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    user.state.singles.profiles = { target_end_date: null, phase: "basics" };
    expect(await saveArtifact("plan", "新しい本文")).toEqual({ ok: false, message: NOT_IN_DEVELOPMENT });
    expect(await reviewArtifact("plan")).toEqual({ ok: false, message: NOT_IN_DEVELOPMENT });
    expect(user.state.inserts).toHaveLength(0);
    expect(admin.state.inserts).toHaveLength(0);
    expect(requestReview).not.toHaveBeenCalled();
    expect(user.state.filters).toContainEqual({ table: "profiles", method: "eq", args: ["id", "user-1"] });
  });

  test("プロフィールが読めなければ保存もレビューもしない", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    delete user.state.singles.profiles;
    expect((await saveArtifact("plan", "新しい本文")).ok).toBe(false);
    expect((await reviewArtifact("plan")).ok).toBe(false);
    expect(user.state.inserts).toHaveLength(0);
    expect(requestReview).not.toHaveBeenCalled();
  });

  test("phase が不正なら断る", async () => {
    expect(await saveArtifact("build", "本文")).toEqual({ ok: false, message: NOT_FOUND });
    expect(await reviewArtifact("../plan")).toEqual({ ok: false, message: NOT_FOUND });
    expect(user.state.inserts).toHaveLength(0);
    expect(requestReview).not.toHaveBeenCalled();
  });
});

describe("saveArtifact", () => {
  test("保存すると app_no = 1 で insert し、ページを再検証する", async () => {
    expect(await saveArtifact("plan", "企画の本文")).toEqual({ ok: true, id: "new-artifact" });
    expect(user.state.inserts).toEqual([
      { table: "phase_artifacts", row: { user_id: "user-1", app_no: 1, phase: "plan", body: "企画の本文" } },
    ]);
    expect(user.state.filters).toContainEqual({ table: "phase_artifacts", method: "eq", args: ["app_no", 1] });
    expect(user.state.filters).toContainEqual({ table: "phase_artifacts", method: "eq", args: ["user_id", "user-1"] });
    expect(revalidatePath).toHaveBeenCalledWith("/development/plan");
    expect(revalidatePath).toHaveBeenCalledWith("/");
  });

  test("長すぎる本文は保存しない", async () => {
    expect(await saveArtifact("plan", "あ".repeat(50001))).toEqual({
      ok: false,
      message: "長すぎて保存できません（50,000字まで）",
    });
    expect(user.state.inserts).toHaveLength(0);
  });

  test("鍵のかかったフェーズには保存できない", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    expect(await saveArtifact("requirements", "要件")).toEqual({ ok: false, message: LOCKED });
    expect(user.state.inserts).toHaveLength(0);
  });

  test("前のフェーズのレビューがあれば保存できる", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    user.state.tables.artifact_reviews = [rev("r1", "a1", "plan", "2026-12-09T01:00:00.000Z")];
    expect(await saveArtifact("requirements", "要件")).toEqual({ ok: true, id: "new-artifact" });
  });

  test("本文が同じなら新しい版を作らない", async () => {
    user.state.tables.phase_artifacts = [
      art("a2", "plan", "2026-12-09T02:00:00.000Z", "同じ本文"),
      art("a1", "plan", "2026-12-09T00:00:00.000Z", "古い本文"),
    ];
    expect(await saveArtifact("plan", "同じ本文")).toEqual({ ok: true, id: "a2" });
    expect(user.state.inserts).toHaveLength(0);
  });

  test("DB エラーは ok:false", async () => {
    user.state.insertResult = { data: null, error: { code: "x", message: "boom" } };
    expect(await saveArtifact("plan", "本文")).toEqual({
      ok: false,
      message: "保存できませんでした。時間をおいてもう一度お試しください",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("reviewArtifact", () => {
  test("保存版が無ければレビューしない", async () => {
    expect(await reviewArtifact("plan")).toEqual({ ok: false, message: "先に保存してください" });
    expect(requestReview).not.toHaveBeenCalled();
    expect(admin.state.inserts).toHaveLength(0);
  });

  test("8,001字の版は AI に送らない", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z", "あ".repeat(8001))];
    expect(await reviewArtifact("plan")).toEqual({
      ok: false,
      message: "長すぎます。8,000字以内にしてからレビューを受けてください（保存はできています）",
    });
    expect(requestReview).toHaveBeenCalledTimes(0);
    expect(admin.state.inserts).toHaveLength(0);
  });

  test("鍵のかかったフェーズはレビューしない", async () => {
    user.state.tables.phase_artifacts = [art("b1", "requirements", "2026-12-09T00:00:00.000Z")];
    expect(await reviewArtifact("requirements")).toEqual({ ok: false, message: LOCKED });
    expect(requestReview).not.toHaveBeenCalled();
    expect(admin.state.inserts).toHaveLength(0);
  });

  test("今日20回レビュー済みなら AI を呼ばない", async () => {
    const now = new Date().toISOString();
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    user.state.tables.artifact_reviews = Array.from({ length: 20 }, (_, i) => rev(`r${i}`, "a1", "plan", now));
    expect(await reviewArtifact("plan")).toEqual({ ok: false, message: "今日のレビューは20回までです。明日またどうぞ" });
    expect(requestReview).not.toHaveBeenCalled();
    expect(admin.state.inserts).toHaveLength(0);
  });

  test("昨日までのレビューは数えない", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-01T00:00:00.000Z")];
    user.state.tables.artifact_reviews = Array.from({ length: 20 }, (_, i) =>
      rev(`r${i}`, "a1", "plan", "2026-12-01T01:00:00.000Z"),
    );
    expect((await reviewArtifact("plan")).ok).toBe(true);
    expect(requestReview).toHaveBeenCalledTimes(1);
  });

  test("AI が使えなくても unavailable の行を残して先に進める", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    requestReview.mockResolvedValue({ status: "unavailable", reason: "no_key", model: "test-model" });
    const r = await reviewArtifact("plan");
    expect(r).toEqual({
      ok: true,
      review: {
        status: "unavailable",
        message: "いまは AI のレビューを受けられませんでした。先に進めます。あとでもう一度レビューできます",
      },
    });
    expect(r.ok && r.review.status).toBe("unavailable");
    expect(admin.state.inserts).toEqual([
      {
        table: "artifact_reviews",
        row: expect.objectContaining({ status: "unavailable", result: null, artifact_id: "a1", user_id: "user-1" }),
      },
    ]);
  });

  test("混み合っているときは待つように伝える", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    requestReview.mockResolvedValue({ status: "unavailable", reason: "rate_limited", model: "test-model" });
    expect(await reviewArtifact("plan")).toEqual({
      ok: true,
      review: {
        status: "unavailable",
        message: "AI が混み合っています。しばらく待ってからもう一度どうぞ。先に進むことはできます",
      },
    });
    expect(admin.state.inserts).toHaveLength(1);
  });

  test("1 日の AI の枠を使い切ったときは、明日またレビューできると伝える", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    requestReview.mockResolvedValue({ status: "unavailable", reason: "rate_limited", scope: "day", model: "test-model" });
    expect(await reviewArtifact("plan")).toEqual({
      ok: true,
      review: {
        status: "unavailable",
        message: "今日は AI の無料枠を使い切りました。明日またレビューできます。先に進むことはできます",
      },
    });
    expect(admin.state.inserts).toHaveLength(1);
  });

  test("AI の時間切れでも unavailable の行を残し、時間切れの文言を返す", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    requestReview.mockResolvedValue({ status: "unavailable", reason: "timeout", model: "test-model" });
    expect(await reviewArtifact("plan")).toEqual({
      ok: true,
      review: {
        status: "unavailable",
        message: "AI の返事に時間がかかりすぎました。少し待ってからもう一度どうぞ。先に進むことはできます",
      },
    });
    expect(admin.state.inserts).toEqual([
      {
        table: "artifact_reviews",
        row: expect.objectContaining({ status: "unavailable", result: null, artifact_id: "a1" }),
      },
    ]);
  });

  test("成功したら ok の行を残す", async () => {
    user.state.tables.phase_artifacts = [
      art("b2", "requirements", "2026-12-09T03:00:00.000Z", "要件の最新"),
      art("a2", "plan", "2026-12-09T02:00:00.000Z", "企画の最新"),
      art("b1", "requirements", "2026-12-09T01:00:00.000Z", "要件の古い版"),
      art("a1", "plan", "2026-12-09T00:00:00.000Z", "企画の古い版"),
    ];
    user.state.tables.artifact_reviews = [rev("r1", "a1", "plan", "2026-12-01T01:00:00.000Z")];
    user.state.singles.profiles = { target_end_date: "2027-01-31", phase: "development" };

    const r = await reviewArtifact("requirements");
    expect(r).toEqual({ ok: true, review: { status: "ok", result: okResult } });
    expect(admin.state.inserts).toEqual([
      {
        table: "artifact_reviews",
        row: {
          user_id: "user-1",
          app_no: 1,
          artifact_id: "b2",
          phase: "requirements",
          status: "ok",
          result: okResult,
          model: "test-model",
        },
      },
    ]);
    const input = requestReview.mock.calls[0][0] as Record<string, unknown>;
    expect(input).toMatchObject({
      phaseId: "requirements",
      phaseTitle: "要件定義",
      purpose: "要件定義の目的",
      scope: { basics: ["HTML"], development: ["Supabase"] },
      previous: { title: "企画", body: "企画の最新" },
      body: "要件の最新",
    });
    expect(typeof input.remainingDays).toBe("number");
    expect(revalidatePath).toHaveBeenCalledWith("/development/requirements");
  });

  test("前のフェーズの長い本文は 8,000 字で切って AI に送る", async () => {
    const note = "（長いので、ここまでを参考にしています）";
    user.state.tables.phase_artifacts = [
      art("b1", "requirements", "2026-12-09T03:00:00.000Z", "要件"),
      art("a1", "plan", "2026-12-09T00:00:00.000Z", "あ".repeat(50001)),
    ];
    user.state.tables.artifact_reviews = [rev("r1", "a1", "plan", "2026-12-01T01:00:00.000Z")];
    const r = await reviewArtifact("requirements");
    expect(r.ok).toBe(true);
    expect(requestReview).toHaveBeenCalledTimes(1);
    const prev = (requestReview.mock.calls[0][0] as { previous: { body: string } }).previous;
    expect(prev.body.endsWith(note)).toBe(true);
    expect(prev.body.length).toBeLessThanOrEqual(8000 + note.length + 1);
    expect(prev.body.startsWith("あ".repeat(8000))).toBe(true);
    expect(admin.state.inserts).toHaveLength(1);
  });

  test("前のフェーズが 8,000 字以内ならそのまま送る", async () => {
    user.state.tables.phase_artifacts = [
      art("b1", "requirements", "2026-12-09T03:00:00.000Z", "要件"),
      art("a1", "plan", "2026-12-09T00:00:00.000Z", "い".repeat(8000)),
    ];
    user.state.tables.artifact_reviews = [rev("r1", "a1", "plan", "2026-12-01T01:00:00.000Z")];
    await reviewArtifact("requirements");
    expect((requestReview.mock.calls[0][0] as { previous: { body: string } }).previous.body).toBe("い".repeat(8000));
  });

  test("終了日が無ければ remainingDays は null、plan に前のフェーズは無い", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    await reviewArtifact("plan");
    expect(requestReview.mock.calls[0][0]).toMatchObject({ remainingDays: null, previous: null });
  });

  test("学習者のクライアントで artifact_reviews に書かない", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    await reviewArtifact("plan");
    requestReview.mockResolvedValue({ status: "unavailable", reason: "error", model: "test-model" });
    await reviewArtifact("plan");
    expect(user.state.inserts.filter((i) => i.table === "artifact_reviews")).toHaveLength(0);
    expect(admin.state.inserts.filter((i) => i.table === "artifact_reviews")).toHaveLength(2);
  });

  test("レビューの行を書けなかったら、レビューを保存できなかったと伝える", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    admin.state.insertResult = { data: null, error: { code: "x", message: "boom" } };
    expect(await reviewArtifact("plan")).toEqual({ ok: false, message: REVIEW_SAVE_FAILED });
  });

  test("管理用クライアントが作れなければ AI を呼ばずに断る（無料枠を使わない）", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    createSupabaseAdminClient.mockImplementationOnce(() => {
      throw new Error("Supabase の管理用環境変数が設定されていません");
    });
    expect(await reviewArtifact("plan")).toEqual({ ok: false, message: REVIEW_SAVE_FAILED });
    expect(requestReview).not.toHaveBeenCalled();
    expect(admin.state.inserts).toHaveLength(0);
  });
});

describe("enterDevelopment", () => {
  test("enterDevelopment は rpc を呼んで / へ", async () => {
    await expect(enterDevelopment()).rejects.toThrow("NEXT_REDIRECT:/");
    expect(user.client.rpc).toHaveBeenCalledWith("enter_development");
    expect(redirect).toHaveBeenCalledWith("/");
  });

  test("rpc が失敗したら移らない", async () => {
    user.client.rpc.mockResolvedValueOnce({ data: null, error: { code: "x", message: "boom" } } as never);
    const r = await enterDevelopment();
    expect(r.ok).toBe(false);
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("振り返り（retro）", () => {
  const RETRO_NEEDS_VERSION = "振り返りは、プロジェクトを一度「保存（版にする）」してから書けます";
  const allReviewed = () => {
    user.state.tables.phase_artifacts = [
      art("a1", "plan", "2026-12-09T00:00:00.000Z"),
      art("a2", "requirements", "2026-12-09T00:00:00.000Z"),
      art("a3", "design", "2026-12-09T00:00:00.000Z"),
      art("a4", "tasks", "2026-12-09T00:00:00.000Z", "タスクの表"),
    ];
    user.state.tables.artifact_reviews = [
      rev("r1", "a1", "plan", "2026-12-09T01:00:00.000Z"),
      rev("r2", "a2", "requirements", "2026-12-09T01:00:00.000Z"),
      rev("r3", "a3", "design", "2026-12-09T01:00:00.000Z"),
      rev("r4", "a4", "tasks", "2026-12-09T01:00:00.000Z"),
    ];
  };

  test("プロジェクトの版が無ければ、4つレビュー済みでも保存しない", async () => {
    allReviewed();
    user.state.tables.project_versions = [];
    expect(await saveArtifact("retro", "振り返りの本文")).toEqual({ ok: false, message: RETRO_NEEDS_VERSION });
    expect(user.state.inserts).toHaveLength(0);
    expect(user.state.filters).toContainEqual({ table: "project_versions", method: "eq", args: ["user_id", "user-1"] });
  });

  test("プロジェクトの版が無ければ、保存済みの振り返りでもレビューしない", async () => {
    allReviewed();
    user.state.tables.phase_artifacts.push(art("e1", "retro", "2026-12-09T02:00:00.000Z"));
    user.state.tables.project_versions = [];
    expect(await reviewArtifact("retro")).toEqual({ ok: false, message: RETRO_NEEDS_VERSION });
    expect(requestReview).not.toHaveBeenCalled();
    expect(admin.state.inserts).toHaveLength(0);
  });

  test("版が1つあれば保存できる", async () => {
    user.state.tables.project_versions = [{ id: "v1" }];
    expect(await saveArtifact("retro", "振り返りの本文")).toEqual({ ok: true, id: "new-artifact" });
    expect(user.state.inserts).toEqual([
      { table: "phase_artifacts", row: { user_id: "user-1", app_no: 1, phase: "retro", body: "振り返りの本文" } },
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/development/retro");
  });

  test("版が1つあればレビューでき、前のフェーズとしてタスク分解を渡す", async () => {
    allReviewed();
    user.state.tables.phase_artifacts.push(art("e1", "retro", "2026-12-09T02:00:00.000Z"));
    user.state.tables.project_versions = [{ id: "v1" }];
    expect((await reviewArtifact("retro")).ok).toBe(true);
    expect(requestReview).toHaveBeenCalledWith(
      expect.objectContaining({ phaseTitle: "振り返り", previous: { title: "タスク分解", body: "タスクの表" } }),
    );
    expect(admin.state.inserts).toEqual([
      { table: "artifact_reviews", row: expect.objectContaining({ phase: "retro", artifact_id: "e1" }) },
    ]);
  });
});

describe("失敗の記録（error_logs）", () => {
  test("成果物を保存できなかったら、学習者・artifact_save・コードと文を記録する（本文は入れない）", async () => {
    user.state.insertResult = { data: null, error: { code: "PGRST301", message: "JWT expired" } };
    await saveArtifact("plan", "ひみつの企画");
    expect(logError).toHaveBeenCalledWith("user-1", "artifact_save", "PGRST301 JWT expired");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("ひみつの企画");
  });

  test("保存が例外で終わったときも記録する", async () => {
    user.state.singles.profiles = null;
    await saveArtifact("plan", "本文");
    expect(logError).toHaveBeenCalledWith("user-1", "artifact_save", expect.stringMatching(/^Error: profiles/));
  });

  test("AI のレビューを受けられなかった理由を記録する（1 日の枠なら day も）", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    requestReview.mockResolvedValue({ status: "unavailable", reason: "rate_limited", scope: "day", model: "test-model" });
    await reviewArtifact("plan");
    expect(logError).toHaveBeenCalledWith("user-1", "review", "rate_limited (day)");
    logError.mockClear();
    requestReview.mockResolvedValue({ status: "unavailable", reason: "no_key", model: "test-model" });
    await reviewArtifact("plan");
    expect(logError).toHaveBeenCalledWith("user-1", "review", "no_key");
  });

  test("レビューの行を書けなかったとき・管理用クライアントを作れないときも記録する", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    admin.state.insertResult = { data: null, error: { code: "23514", message: "check violation" } };
    await reviewArtifact("plan");
    expect(logError).toHaveBeenCalledWith("user-1", "review", "23514 check violation");
    logError.mockClear();
    createSupabaseAdminClient.mockImplementationOnce(() => {
      throw new Error("no env");
    });
    await reviewArtifact("plan");
    expect(logError).toHaveBeenCalledWith("user-1", "review", "Error: no env");
  });

  test("レビューを受けられたとき・保存できたときは記録しない", async () => {
    user.state.tables.phase_artifacts = [art("a1", "plan", "2026-12-09T00:00:00.000Z")];
    await reviewArtifact("plan");
    await saveArtifact("plan", "新しい本文");
    expect(logError).not.toHaveBeenCalled();
  });
});
