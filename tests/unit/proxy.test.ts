import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";

const getClaims = vi.fn();
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getClaims } }) }));
vi.mock("@/lib/supabase/env", () => ({
  readSupabasePublicEnv: () => ({ url: "https://x.supabase.co", publishableKey: "pk" }),
}));

const { isServerActionRequest, proxy, shouldRedirectToLogin } = await import("@/proxy");
const { NOT_FOUND_BODY } = await import("@/lib/project/public-host");

beforeEach(() => {
  getClaims.mockReset();
  getClaims.mockResolvedValue({ data: null });
  vi.stubEnv("PUBLIC_APP_HOST", "pub.example");
});

afterEach(() => {
  vi.unstubAllEnvs();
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
    expect(shouldRedirectToLogin("/api/hint", false)).toBe(false);
    expect(shouldRedirectToLogin("/api/hint", true)).toBe(false);
    expect(shouldRedirectToLogin("/api", false)).toBe(false);
  });
  test("/api で始まるだけのページは送る", () => {
    expect(shouldRedirectToLogin("/apix", false)).toBe(true);
  });
  test("Server Action の呼び出しは送らない（アクションがログイン切れのメッセージを返す）", () => {
    expect(shouldRedirectToLogin("/stumbles", false, { serverAction: true })).toBe(false);
    expect(shouldRedirectToLogin("/stumbles", false, { serverAction: false })).toBe(true);
  });
});

describe("isServerActionRequest", () => {
  test("next-action ヘッダー付きの POST だけが Server Action", () => {
    const h = (init: Record<string, string>) => new Headers(init);
    expect(isServerActionRequest({ method: "POST", headers: h({ "next-action": "abc" }) })).toBe(true);
    expect(isServerActionRequest({ method: "POST", headers: h({ "Next-Action": "abc" }) })).toBe(true);
    expect(isServerActionRequest({ method: "POST", headers: h({}) })).toBe(false);
    expect(isServerActionRequest({ method: "GET", headers: h({ "next-action": "abc" }) })).toBe(false);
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

  test("未ログインの Server Action（next-action 付き POST）はリダイレクトせず通す", async () => {
    for (const path of ["/assignments/x", "/stumbles", "/mentor/invite"]) {
      const res = await proxy(
        new NextRequest(`https://codeship.example${path}`, {
          method: "POST",
          headers: { "next-action": "0123abcd", "content-type": "text/plain;charset=UTF-8" },
        }),
      );
      expect(res.status, path).toBe(200);
      expect(res.headers.get("location"), path).toBeNull();
      expect(res.headers.get("x-middleware-next"), path).toBe("1");
    }
  });

  test("未ログインで next-action の無い POST は /login へリダイレクト", async () => {
    const res = await proxy(new NextRequest("https://codeship.example/stumbles", { method: "POST" }));
    expect(res.status).toBe(307);
  });

  test("未ログインのページは /login へリダイレクト", async () => {
    const res = await proxy(new NextRequest("https://codeship.example/assignments/x"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://codeship.example/login");
  });
});

describe("proxy: 公開ホスト", () => {
  const ID = "AbCdEfGhIjKlMnOpQrSt_-";
  // 本物の proxy には nextConfig が渡り、nextUrl が末尾の / を残す（渡さないと外れる）
  const nextConfig = { trailingSlash: false };
  function req(pathname: string, host: string, init: { method?: string; headers?: Record<string, string> } = {}) {
    return new NextRequest(`https://${host}${pathname}`, {
      method: init.method,
      headers: { host, cookie: "sb-x-auth-token=secret", ...init.headers },
      nextConfig,
    });
  }

  test("公開ホストの /p/<id> は /p/<id>/ へ 308（クエリは残す。Cookie を付けない）", async () => {
    const res = await proxy(req(`/p/${ID}?a=1`, "pub.example"));
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe(`https://pub.example/p/${ID}/?a=1`);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(getClaims).not.toHaveBeenCalled();
  });

  test("公開ホストの /p/<id>/... は、セッションを見ずに通す（Cookie を付けない）", async () => {
    for (const path of [`/p/${ID}/`, `/p/${ID}/index.html`, `/p/${ID}/lib/crypto.js`, `/p/${ID}/lib%2Fcrypto.js`]) {
      const res = await proxy(req(path, "pub.example"));
      expect(res.status, path).toBe(200);
      expect(res.headers.get("x-middleware-next"), path).toBe("1");
      expect(res.headers.get("set-cookie"), path).toBeNull();
      expect(res.headers.get("location"), path).toBeNull();
    }
    expect(getClaims).not.toHaveBeenCalled();
  });

  test("公開ホストで .. や %2e%2e を使っても /p/ の外には出られない", async () => {
    // URL の解析で /p/<id>/%2e%2e/%2e%2e/login は /login になる → 404
    for (const path of [`/p/${ID}/../../login`, `/p/${ID}/%2e%2e/%2e%2e/login`, `/p/${ID}/%2E%2E/%2E%2E/api/submissions`]) {
      const res = await proxy(req(path, "pub.example"));
      expect(res.status, path).toBe(404);
      expect(await res.text(), path).toBe(NOT_FOUND_BODY);
    }
    // /p/<id>/%2e%2e/x は /p/x になる。ID の形でないので転送せず 404
    const res = await proxy(req(`/p/${ID}/%2e%2e/x`, "pub.example"));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe(NOT_FOUND_BODY);
    expect(getClaims).not.toHaveBeenCalled();
  });

  test("公開ホストの /p/ 以外（/login・/・/api・Server Action）は 404", async () => {
    for (const path of ["/login", "/", "/api/submissions", "/assignments/x", "/p", "/px/a", "/auth/accept"]) {
      const res = await proxy(req(path, "pub.example"));
      expect(res.status, path).toBe(404);
      expect(await res.text(), path).toBe(NOT_FOUND_BODY);
      expect(res.headers.get("set-cookie"), path).toBeNull();
      expect(res.headers.get("x-middleware-next"), path).toBeNull();
    }
    const action = await proxy(req("/stumbles", "pub.example", { method: "POST", headers: { "next-action": "abc" } }));
    expect(action.status).toBe(404);
    expect(getClaims).not.toHaveBeenCalled();
  });

  test("公開ホストでない /p/ は 404（ログイン済みでも）", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "u1" } } });
    for (const path of [`/p/${ID}/`, `/p/${ID}`, `/p/${ID}/index.html`, "/p"]) {
      const res = await proxy(req(path, "codeship.example"));
      expect(res.status, path).toBe(404);
      expect(await res.text(), path).toBe(NOT_FOUND_BODY);
      expect(res.headers.get("x-middleware-next"), path).toBeNull();
    }
  });

  test("Host ヘッダーで見分ける（127.0.0.1:3000 と localhost:3000 は別）", async () => {
    vi.stubEnv("PUBLIC_APP_HOST", "127.0.0.1:3000");
    const pub = await proxy(new NextRequest(`http://127.0.0.1:3000/p/${ID}/`, { headers: { host: "127.0.0.1:3000" }, nextConfig }));
    expect(pub.headers.get("x-middleware-next")).toBe("1");
    const main = await proxy(new NextRequest(`http://localhost:3000/p/${ID}/`, { headers: { host: "localhost:3000" }, nextConfig }));
    expect(main.status).toBe(404);
  });

  test("PUBLIC_APP_HOST が未設定なら、どのホストでも /p/ は 404", async () => {
    vi.stubEnv("PUBLIC_APP_HOST", "");
    const res = await proxy(req(`/p/${ID}/`, "pub.example"));
    expect(res.status).toBe(404);
  });

  describe("転送先がほかのオリジンにならない（オープンリダイレクトにしない）", () => {
    // URL の解析で /\evil.com/ は //evil.com/ になる。new URL("//evil.com", base) は https://evil.com/ に化ける
    const tricky = ["//evil.com/", "/\\evil.com/", "///evil.com/", "//evil.com/p/x/", "/%2F%2Fevil.com/", "/%5Cevil.com/"];

    function expectSameOriginOr404(res: Response, host: string, path: string) {
      const location = res.headers.get("location");
      if (res.status === 404 || location === null) {
        expect(location, path).toBeNull();
        return;
      }
      expect(location.startsWith("//"), `${path} → ${location}`).toBe(false);
      expect(location.includes("\\"), `${path} → ${location}`).toBe(false);
      const resolved = new URL(location, `https://${host}/`);
      expect(resolved.origin, `${path} → ${location}`).toBe(`https://${host}`);
      // 相対にしたときも、ブラウザが別のホストとして読まない
      expect(resolved.pathname.startsWith("//"), `${path} → ${location}`).toBe(false);
    }

    test("本体のホスト: 転送しても同じオリジンのまま（か 404）", async () => {
      for (const path of tricky) {
        expectSameOriginOr404(await proxy(req(path, "codeship.example")), "codeship.example", path);
      }
    });

    test("本体のホスト: // や \\ で始まるパスは 404", async () => {
      for (const path of ["//evil.com/", "/\\evil.com/", "///evil.com/", "//evil.com"]) {
        const res = await proxy(req(path, "codeship.example"));
        expect(res.status, path).toBe(404);
        expect(res.headers.get("location"), path).toBeNull();
      }
      expect(getClaims).not.toHaveBeenCalled();
    });

    test("本体のホスト: エンコードした / や \\ は、同じオリジンのパスのまま", async () => {
      const res = await proxy(req("/%2F%2Fevil.com/?a=1", "codeship.example"));
      expect(res.status).toBe(308);
      expect(res.headers.get("location")).toBe("https://codeship.example/%2F%2Fevil.com?a=1");
      const bs = await proxy(req("/%5Cevil.com/", "codeship.example"));
      expect(bs.headers.get("location")).toBe("https://codeship.example/%5Cevil.com");
    });

    test("公開ホスト: どれも 404（転送しない）", async () => {
      for (const path of [...tricky, "//evil.com", "/p//evil.com", "/p/\\evil.com", `//p/${ID}`]) {
        const res = await proxy(req(path, "pub.example"));
        expect(res.status, path).toBe(404);
        expect(res.headers.get("location"), path).toBeNull();
      }
    });

    test("公開ホスト: /p/<id> の転送先は同じオリジンの /p/<id>/", async () => {
      const res = await proxy(req(`/p/${ID}?next=//evil.com`, "pub.example"));
      expect(res.headers.get("location")).toBe(`https://pub.example/p/${ID}/?next=//evil.com`);
      expectSameOriginOr404(res, "pub.example", `/p/${ID}`);
    });
  });

  test("codeship 本体は、末尾の / を外す 308 を続ける（skipTrailingSlashRedirect の代わり）", async () => {
    const res = await proxy(req("/assignments/x/?a=1", "codeship.example"));
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://codeship.example/assignments/x?a=1");
    expect(getClaims).not.toHaveBeenCalled();
    const root = await proxy(req("/", "codeship.example"));
    expect(root.status).toBe(307); // 未ログインなので /login へ（末尾の / の転送ではない）
  });
});
