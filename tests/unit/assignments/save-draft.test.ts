import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

/** drafts への書き込み（update / insert）を記録し、select の結果を返す */
interface Write {
  op: "update" | "insert";
  row: Record<string, unknown>;
  filters: [string, unknown][];
  columns: string;
}
const writeResult = vi.fn<(w: Write) => Promise<{ data: unknown; error: unknown }>>();
const writes: Write[] = [];
function builder(op: Write["op"], row: Record<string, unknown>) {
  const filters: [string, unknown][] = [];
  const b = {
    eq(col: string, value: unknown) {
      filters.push([col, value]);
      return b;
    },
    select(columns: string) {
      const w = { op, row, filters, columns };
      writes.push(w);
      return writeResult(w);
    },
  };
  return b;
}
const from = vi.fn(() => ({
  update: (row: Record<string, unknown>) => builder("update", row),
  insert: (row: Record<string, unknown>) => builder("insert", row),
}));
const createSupabaseServerClient = vi.fn(async () => ({ from }));
const getUserIdOrNull = vi.fn<() => Promise<string | null>>(async () => "user-1");
const getAssignment = vi.fn((id: string) => (id === "js-01-loop" ? { id } : null));

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));
vi.mock("@/lib/auth", () => ({ getUserIdOrNull }));
vi.mock("@/lib/content/load", () => ({ getAssignment }));

const { saveDraft } = await import("@/app/assignments/[id]/actions");

const draft = { html: "<p>hi</p>", css: "p{}", js: "console.log(1)", reflection: "考察" };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-03T03:04:05.000Z"));
  writes.length = 0;
  writeResult.mockReset();
  // 実際の PostgREST と同じく、保存した updated_at を +00:00 付きで返す
  writeResult.mockImplementation(async (w) => ({
    data: [{ updated_at: String(w.row.updated_at).replace("Z", "+00:00") }],
    error: null,
  }));
  from.mockClear();
  createSupabaseServerClient.mockClear();
  getUserIdOrNull.mockClear();
  getAssignment.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("saveDraft", () => {
  test("下書きが無かったとき（基準 null）: 自分の user_id と updated_at を付けて insert し、savedAt を返す", async () => {
    const result = await saveDraft("js-01-loop", draft, null);
    expect(result).toEqual({ ok: true, savedAt: "2026-12-03T03:04:05.000+00:00" });
    expect(getUserIdOrNull).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith("drafts");
    expect(writes).toEqual([
      {
        op: "insert",
        row: {
          user_id: "user-1",
          assignment_id: "js-01-loop",
          html: "<p>hi</p>",
          css: "p{}",
          js: "console.log(1)",
          reflection: "考察",
          updated_at: "2026-12-03T03:04:05.000Z",
        },
        filters: [],
        columns: "updated_at",
      },
    ]);
  });

  test("基準があるとき: 自分の行で updated_at が基準と同じときだけ update する", async () => {
    const result = await saveDraft("js-01-loop", draft, "2026-12-03T01:00:00.123456+00:00");
    expect(result).toEqual({ ok: true, savedAt: "2026-12-03T03:04:05.000+00:00" });
    expect(writes).toEqual([
      {
        op: "update",
        row: {
          html: "<p>hi</p>",
          css: "p{}",
          js: "console.log(1)",
          reflection: "考察",
          updated_at: "2026-12-03T03:04:05.000Z",
        },
        filters: [
          ["user_id", "user-1"],
          ["assignment_id", "js-01-loop"],
          ["updated_at", "2026-12-03T01:00:00.123456+00:00"],
        ],
        columns: "updated_at",
      },
    ]);
  });

  test("ほかの画面で新しく保存されていたら（update が0行）、上書きせず conflict で ok:false", async () => {
    writeResult.mockResolvedValue({ data: [], error: null });
    const result = await saveDraft("js-01-loop", draft, "2026-12-03T01:00:00+00:00");
    expect(result).toEqual({
      ok: false,
      conflict: true,
      message: "別の画面（タブ）で新しい内容が保存されています。ページを再読み込みしてください",
      showToUser: true,
    });
  });

  test("下書きが無いと思っていたのに、ほかの画面で作られていたら（insert が重複）conflict", async () => {
    writeResult.mockResolvedValue({ data: null, error: { code: "23505", message: "duplicate key" } });
    const result = await saveDraft("js-01-loop", draft, null);
    expect(result).toMatchObject({ ok: false, conflict: true, showToUser: true });
  });

  test.each([undefined, 123, "", "not-a-date", "x".repeat(65)])("基準の形がおかしければ保存しない（%s）", async (base) => {
    const result = await saveDraft("js-01-loop", draft, base as unknown as string);
    expect(result.ok).toBe(false);
    expect(writes).toEqual([]);
  });

  test("入力に余計な項目があっても保存しない（user_id を差し替えられない）", async () => {
    await saveDraft("js-01-loop", { ...draft, user_id: "someone-else", updated_at: "2000-01-01" } as typeof draft, null);
    expect(writes[0].row.user_id).toBe("user-1");
    expect(writes[0].row.updated_at).toBe("2026-12-03T03:04:05.000Z");
  });

  test("未ログインなら redirect せず、ログイン切れのメッセージで ok:false（何も保存しない）", async () => {
    getUserIdOrNull.mockResolvedValueOnce(null);
    const result = await saveDraft("js-01-loop", draft, null);
    expect(result).toEqual({
      ok: false,
      message: "ログインが切れました。書いた内容をコピーしてから、もう一度ログインしてください",
      showToUser: true,
    });
    expect(getAssignment).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  test("ログイン確認で例外が出ても ok:false（例外にしない）", async () => {
    getUserIdOrNull.mockRejectedValueOnce(new Error("env"));
    const result = await saveDraft("js-01-loop", draft, null);
    expect(result.ok).toBe(false);
    expect(writes).toEqual([]);
  });

  test("存在しない課題は保存しない", async () => {
    const result = await saveDraft("no-such", draft, null);
    expect(result.ok).toBe(false);
    expect(writes).toEqual([]);
  });

  test.each(["html", "css", "js"] as const)("%s が 50,000 文字を超えたら保存しない", async (key) => {
    const ok = await saveDraft("js-01-loop", { ...draft, [key]: "a".repeat(50_000) }, null);
    expect(ok.ok).toBe(true);
    writes.length = 0;
    const result = await saveDraft("js-01-loop", { ...draft, [key]: "a".repeat(50_001) }, null);
    expect(result).toEqual({ ok: false, message: "文字数が多すぎます（上限 50,000 文字）", showToUser: true });
    expect(writes).toEqual([]);
  });

  test("考察が 5,000 文字を超えたら保存しない", async () => {
    const result = await saveDraft("js-01-loop", { ...draft, reflection: "あ".repeat(5_001) }, null);
    expect(result).toEqual({ ok: false, message: "文字数が多すぎます（上限 5,000 文字）", showToUser: true });
    expect(writes).toEqual([]);
  });

  test("文字列でない値は保存しない", async () => {
    const result = await saveDraft("js-01-loop", { ...draft, js: 1 as unknown as string }, null);
    expect(result.ok).toBe(false);
    expect(writes).toEqual([]);
  });

  test("DB エラーなら ok:false（例外にしない）", async () => {
    writeResult.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const result = await saveDraft("js-01-loop", draft, null);
    expect(result).toEqual({ ok: false, message: "下書きを保存できませんでした", showToUser: false });
  });

  test("クライアント作成で例外が出ても ok:false", async () => {
    createSupabaseServerClient.mockRejectedValueOnce(new Error("env"));
    const result = await saveDraft("js-01-loop", draft, null);
    expect(result.ok).toBe(false);
  });
});
