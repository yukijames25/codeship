import { beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";

const getClaims = vi.fn();
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getClaims } }) }));
vi.mock("@/lib/supabase/env", () => ({
  readSupabasePublicEnv: () => ({ url: "https://x.supabase.co", publishableKey: "pk" }),
}));

const { proxy, shouldRedirectToLogin } = await import("@/proxy");

beforeEach(() => {
  getClaims.mockReset();
  getClaims.mockResolvedValue({ data: null });
});

describe("shouldRedirectToLogin", () => {
  test("未ログインでページを開いたら /login へ", () => {
    expect(shouldRedirectToLogin("/assignments/x", false)).toBe(true);
    expect(shouldRedirectToLogin("/", false)).toBe(true);
  });
  test("ログイン済みなら送らない", () => {
    expect(shouldRedirectToLogin("/assignments/x", true)).toBe(false);
  });
  test("公開ページは送らない", () => {
    expect(shouldRedirectToLogin("/login", false)).toBe(false);
    expect(shouldRedirectToLogin("/auth/accept", false)).toBe(false);
  });
  test("/api/* は送らない（API が 401 の JSON を返す）", () => {
    expect(shouldRedirectToLogin("/api/submissions", false)).toBe(false);
    expect(shouldRedirectToLogin("/api", false)).toBe(false);
  });
  test("/api で始まるだけのページは送る", () => {
    expect(shouldRedirectToLogin("/apix", false)).toBe(true);
  });
});

describe("proxy", () => {
  test("未ログインの /api/submissions はリダイレクトせず通す（セッションの確認はする）", async () => {
    const res = await proxy(new NextRequest("https://codeship.example/api/submissions", { method: "POST" }));
    expect(getClaims).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  test("未ログインのページは /login へリダイレクト", async () => {
    const res = await proxy(new NextRequest("https://codeship.example/assignments/x"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://codeship.example/login");
  });
});
