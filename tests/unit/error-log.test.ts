import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Inserted = { table: string; row: Record<string, unknown> };

/** insert と select を受ける Supabase の偽物。result で返す値を決める。 */
function fakeClient(result: { data?: unknown; error: unknown } | (() => never)) {
  const inserts: Inserted[] = [];
  const calls: string[] = [];
  const from = (table: string) => {
    const respond = () => (typeof result === "function" ? result() : Promise.resolve(result));
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "returns", "abortSignal"]) {
      b[m] = (...args: unknown[]) => {
        calls.push(`${m}(${args.map((a) => JSON.stringify(a)).join(",")})`);
        return b;
      };
    }
    b.insert = (row: Record<string, unknown>) => {
      inserts.push({ table, row });
      return b;
    };
    b.then = (res: (r: unknown) => unknown, rej: (e: unknown) => unknown) => respond().then(res, rej);
    return b;
  };
  return { inserts, calls, client: { from } };
}

let admin = fakeClient({ error: null });
const createSupabaseAdminClient = vi.fn(() => admin.client);
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => createSupabaseAdminClient() }));

const { logError, errorDetail, loadRecentErrors, ERROR_DETAIL_MAX, ERROR_LOG_LIMIT } = await import(
  "@/lib/error-log"
);

const U = "00000000-0000-4000-8000-00000000000a";
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  admin = fakeClient({ error: null });
  createSupabaseAdminClient.mockClear();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("errorDetail", () => {
  test("DB のエラーはコードと文", () => {
    expect(errorDetail({ code: "23505", message: "duplicate key", details: "Failing row (secret)" })).toBe(
      "23505 duplicate key",
    );
  });
  test("例外は名前と文", () => {
    expect(errorDetail(new TypeError("fetch failed"))).toBe("TypeError: fetch failed");
  });
  test("文字はそのまま、それ以外は型だけ", () => {
    expect(errorDetail("rate_limited")).toBe("rate_limited");
    expect(errorDetail(42)).toBe("number");
    expect(errorDetail(null)).toBe("null");
    expect(errorDetail(undefined)).toBe("undefined");
  });
});

describe("logError", () => {
  test("service role で error_logs に 1 行書く", async () => {
    await logError(U, "hint", "rate_limited");
    expect(admin.inserts).toEqual([{ table: "error_logs", row: { user_id: U, kind: "hint", detail: "rate_limited" } }]);
  });

  test("detail は 500 文字で切る", async () => {
    await logError(null, "submission", "あ".repeat(ERROR_DETAIL_MAX + 50));
    expect(admin.inserts[0].row.detail).toBe("あ".repeat(ERROR_DETAIL_MAX));
    expect(admin.inserts[0].row.user_id).toBeNull();
  });

  test("テーブルがまだ無い（migration を流す前）でも例外を出さずに終わる", async () => {
    admin = fakeClient({
      error: { code: "PGRST205", message: "Could not find the table 'public.error_logs' in the schema cache" },
    });
    await expect(logError(U, "review", "timeout")).resolves.toBeUndefined();
    expect(admin.inserts).toHaveLength(1);
  });

  test("Postgres の「テーブルが無い」（42P01）でも例外を出さない", async () => {
    admin = fakeClient({ error: { code: "42P01", message: 'relation "public.error_logs" does not exist' } });
    await expect(logError(U, "review", "timeout")).resolves.toBeUndefined();
  });

  test("管理用クライアントを作れない・insert が例外でも例外を出さない", async () => {
    createSupabaseAdminClient.mockImplementationOnce(() => {
      throw new Error("no env");
    });
    await expect(logError(U, "hint", "x")).resolves.toBeUndefined();
    admin = fakeClient(() => {
      throw new Error("network");
    });
    await expect(logError(U, "hint", "x")).resolves.toBeUndefined();
  });
});

describe("loadRecentErrors", () => {
  test("その学習者の新しい 20 件を読む", async () => {
    const rows = [{ id: "e1", kind: "hint", detail: "timeout", created_at: "2026-12-10T00:00:00Z" }];
    const db = fakeClient({ data: rows, error: null });
    expect(await loadRecentErrors(db.client as never, U)).toEqual(rows);
    expect(db.calls).toContain(`eq("user_id","${U}")`);
    expect(db.calls).toContain('order("created_at",{"ascending":false})');
    expect(db.calls).toContain(`limit(${ERROR_LOG_LIMIT})`);
  });

  test("テーブルがまだ無いときは空（メンターの画面は欄を出さないだけ）", async () => {
    const db = fakeClient({
      data: null,
      error: { code: "PGRST205", message: "Could not find the table 'public.error_logs' in the schema cache" },
    });
    expect(await loadRecentErrors(db.client as never, U)).toEqual([]);
  });

  test("読み出しが例外でも空", async () => {
    const db = fakeClient(() => {
      throw new Error("network");
    });
    expect(await loadRecentErrors(db.client as never, U)).toEqual([]);
  });
});
