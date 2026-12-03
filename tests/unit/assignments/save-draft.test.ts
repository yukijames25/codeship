import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const upsert = vi.fn();
const from = vi.fn(() => ({ upsert }));
const createSupabaseServerClient = vi.fn(async () => ({ from }));
const requireUser = vi.fn(async () => ({ userId: "user-1", profile: {} }));
const getAssignment = vi.fn((id: string) => (id === "js-01-loop" ? { id } : null));

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient }));
vi.mock("@/lib/auth", () => ({ requireUser }));
vi.mock("@/lib/content/load", () => ({ getAssignment }));

const { saveDraft } = await import("@/app/assignments/[id]/actions");

const draft = { html: "<p>hi</p>", css: "p{}", js: "console.log(1)", reflection: "考察" };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-03T03:04:05.000Z"));
  upsert.mockReset();
  upsert.mockResolvedValue({ error: null });
  from.mockClear();
  createSupabaseServerClient.mockClear();
  requireUser.mockClear();
  getAssignment.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("saveDraft", () => {
  test("成功時: 自分の user_id と updated_at を付けて drafts に upsert し、savedAt を返す", async () => {
    const result = await saveDraft("js-01-loop", draft);
    expect(result).toEqual({ ok: true, savedAt: "2026-12-03T03:04:05.000Z" });
    expect(requireUser).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith("drafts");
    expect(upsert).toHaveBeenCalledWith(
      {
        user_id: "user-1",
        assignment_id: "js-01-loop",
        html: "<p>hi</p>",
        css: "p{}",
        js: "console.log(1)",
        reflection: "考察",
        updated_at: "2026-12-03T03:04:05.000Z",
      },
      { onConflict: "user_id,assignment_id" },
    );
  });

  test("入力に余計な項目があっても保存しない（user_id を差し替えられない）", async () => {
    await saveDraft("js-01-loop", { ...draft, user_id: "someone-else" } as typeof draft);
    expect(upsert.mock.calls[0][0].user_id).toBe("user-1");
  });

  test("requireUser を最初に呼ぶ（未ログインならそこで止まる）", async () => {
    requireUser.mockRejectedValueOnce(new Error("REDIRECT:/login"));
    await expect(saveDraft("js-01-loop", draft)).rejects.toThrow("REDIRECT:/login");
    expect(getAssignment).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  test("存在しない課題は保存しない", async () => {
    const result = await saveDraft("no-such", draft);
    expect(result.ok).toBe(false);
    expect(upsert).not.toHaveBeenCalled();
  });

  test.each(["html", "css", "js"] as const)("%s が 50,000 文字を超えたら保存しない", async (key) => {
    const ok = await saveDraft("js-01-loop", { ...draft, [key]: "a".repeat(50_000) });
    expect(ok.ok).toBe(true);
    upsert.mockClear();
    const result = await saveDraft("js-01-loop", { ...draft, [key]: "a".repeat(50_001) });
    expect(result).toEqual({ ok: false, message: "文字数が多すぎます（上限 50,000 文字）" });
    expect(upsert).not.toHaveBeenCalled();
  });

  test("考察が 5,000 文字を超えたら保存しない", async () => {
    const result = await saveDraft("js-01-loop", { ...draft, reflection: "あ".repeat(5_001) });
    expect(result).toEqual({ ok: false, message: "文字数が多すぎます（上限 5,000 文字）" });
    expect(upsert).not.toHaveBeenCalled();
  });

  test("文字列でない値は保存しない", async () => {
    const result = await saveDraft("js-01-loop", { ...draft, js: 1 as unknown as string });
    expect(result.ok).toBe(false);
    expect(upsert).not.toHaveBeenCalled();
  });

  test("DB エラーなら ok:false（例外にしない）", async () => {
    upsert.mockResolvedValue({ error: { message: "boom" } });
    const result = await saveDraft("js-01-loop", draft);
    expect(result.ok).toBe(false);
  });

  test("クライアント作成で例外が出ても ok:false", async () => {
    createSupabaseServerClient.mockRejectedValueOnce(new Error("env"));
    const result = await saveDraft("js-01-loop", draft);
    expect(result.ok).toBe(false);
  });
});
