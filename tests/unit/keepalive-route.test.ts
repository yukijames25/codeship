import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

type QueryResult = { data: unknown; error: { message: string } | null };
const limit = vi.fn<(n: number) => Promise<QueryResult>>();
const select = vi.fn(() => ({ limit }));
const from = vi.fn(() => ({ select }));
const createSupabaseAdminClient = vi.fn(() => ({ from }));

vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient }));

const route = await import("@/app/api/keepalive/route");

const SECRET = "test-cron-secret-placeholder";

function get(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/keepalive", { method: "GET", headers });
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRET);
  limit.mockReset();
  limit.mockResolvedValue({ data: [{ id: "u1" }], error: null });
  select.mockClear();
  from.mockClear();
  createSupabaseAdminClient.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/keepalive", () => {
  test("キャッシュしない", () => {
    expect(route.dynamic).toBe("force-dynamic");
  });

  test("CRON_SECRET が無いときは、どんな Authorization でも 401 で DB に触らない", async () => {
    vi.stubEnv("CRON_SECRET", "");
    for (const auth of ["Bearer ", "Bearer undefined", `Bearer ${SECRET}`]) {
      const res = await route.GET(get({ authorization: auth }));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ ok: false });
    }
    const res = await route.GET(get());
    expect(res.status).toBe(401);
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  test("Authorization が無い・ちがうときは 401 で DB に触らない", async () => {
    const cases: Record<string, string>[] = [{}, { authorization: SECRET }, { authorization: `Bearer ${SECRET}x` }, { authorization: `bearer ${SECRET}` }];
    for (const headers of cases) {
      const res = await route.GET(get(headers));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ ok: false });
    }
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  test("正しい鍵なら DB に 1 回問い合わせて ok: true", async () => {
    const res = await route.GET(get({ authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true });
    expect(from).toHaveBeenCalledWith("profiles");
    expect(select).toHaveBeenCalledWith("id");
    expect(limit).toHaveBeenCalledWith(1);
  });

  test("問い合わせが失敗したら 500（Vercel のログで気づけるように）", async () => {
    limit.mockResolvedValue({ data: null, error: { message: "paused" } });
    const res = await route.GET(get({ authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false });
  });

  test("管理用クライアントが作れない（環境変数が無い）ときも 500", async () => {
    createSupabaseAdminClient.mockImplementationOnce(() => {
      throw new Error("env missing");
    });
    const res = await route.GET(get({ authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false });
  });
});

describe("vercel.json", () => {
  test("1 日 1 回 /api/keepalive を呼ぶ cron がある（Hobby は 1 日 1 回まで）", () => {
    const config = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")) as {
      crons?: { path: string; schedule: string }[];
    };
    expect(config.crons).toEqual([{ path: "/api/keepalive", schedule: "17 3 * * *" }]);
  });
});
