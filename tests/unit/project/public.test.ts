import { beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

/** projects / project_versions の行（テストごとに差しかえる） */
type ProjectRow = { id: string; public_id: string | null; published_version_id: string | null };
type VersionRow = { id: string; project_id: string; files: unknown };
let projects: ProjectRow[] = [];
let versions: VersionRow[] = [];
const fromCalls: string[] = [];

/** supabase-js の select().eq().eq().maybeSingle() / .not() だけを真似る */
function fakeAdmin() {
  return {
    from(table: string) {
      fromCalls.push(table);
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      const builder = {
        select() {
          return builder;
        },
        eq(col: string, value: unknown) {
          filters.push((row) => row[col] === value);
          return builder;
        },
        not(col: string, op: string, value: unknown) {
          if (op !== "is" || value !== null) throw new Error("unexpected not()");
          filters.push((row) => row[col] !== null);
          return builder;
        },
        async maybeSingle() {
          const rows = (table === "projects" ? projects : versions) as Array<Record<string, unknown>>;
          const hit = rows.filter((row) => filters.every((f) => f(row)));
          return { data: hit[0] ?? null, error: null };
        },
      };
      return builder;
    },
  };
}
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => fakeAdmin() }));

const { loadPublishedFile } = await import("@/lib/project/public");
const { isPublicAppHost, configuredPublicAppHost, publicProjectUrl, parsePublicPath, NOT_FOUND_BODY } = await import(
  "@/lib/project/public-host"
);
const { GET } = await import("@/app/p/[publicId]/[[...path]]/route");
const { PUBLIC_SHIM_TAG } = await import("@/lib/project/public-shim");
/** 公開した index.html は、doctype のすぐあとに代わりの保存先の script が入って返る */
const SERVED_INDEX = `<!doctype html>${PUBLIC_SHIM_TAG}<p>公開した版</p>`;

const PUBLIC_ID = "AbCdEfGhIjKlMnOpQrSt_-";
const OTHER_ID = "ZZZZZZZZZZZZZZZZZZZZZZ";
const UNPUBLISHED_ID = "UUUUUUUUUUUUUUUUUUUUUU";
const NO_VERSION_ID = "NNNNNNNNNNNNNNNNNNNNNN";

beforeEach(() => {
  vi.unstubAllEnvs();
  fromCalls.length = 0;
  projects = [
    { id: "p1", public_id: PUBLIC_ID, published_version_id: "v1" },
    { id: "p2", public_id: OTHER_ID, published_version_id: "v3" },
    // 「公開をやめる」と public_id が null になる。古い ID ではもう引けない
    { id: "p3", public_id: null, published_version_id: null },
    // public_id はあるが版が無い（ふつうは起きないが、念のため）
    { id: "p4", public_id: NO_VERSION_ID, published_version_id: null },
  ];
  versions = [
    {
      id: "v1",
      project_id: "p1",
      files: {
        "index.html": "<!doctype html><p>公開した版</p>",
        "style.css": "p{color:red}",
        "app.js": "import { x } from './lib/crypto.js';",
        "lib/crypto.js": "export const x = 1;",
      },
    },
    { id: "v2", project_id: "p1", files: { "index.html": "<p>保存しただけの新しい版</p>" } },
    { id: "v3", project_id: "p2", files: { "index.html": "<p>ほかの人のページ</p>", "secret.js": "x" } },
  ];
});

describe("isPublicAppHost", () => {
  test("PUBLIC_APP_HOST と完全一致するときだけ true", () => {
    const env = { PUBLIC_APP_HOST: "codeship-pub.vercel.app" };
    expect(isPublicAppHost("codeship-pub.vercel.app", env)).toBe(true);
    expect(isPublicAppHost("CODESHIP-PUB.vercel.app", env)).toBe(true);
    expect(isPublicAppHost("codeship.vercel.app", env)).toBe(false);
    expect(isPublicAppHost("x.codeship-pub.vercel.app", env)).toBe(false);
    expect(isPublicAppHost("codeship-pub.vercel.app.evil.example", env)).toBe(false);
    expect(isPublicAppHost("codeship-pub.vercel.app:443", env)).toBe(false);
    expect(isPublicAppHost(null, env)).toBe(false);
    expect(isPublicAppHost("", env)).toBe(false);
  });
  test("ポートまで見る（手元の 127.0.0.1:3000 と localhost:3000 を分ける）", () => {
    const env = { PUBLIC_APP_HOST: "127.0.0.1:3000" };
    expect(isPublicAppHost("127.0.0.1:3000", env)).toBe(true);
    expect(isPublicAppHost("localhost:3000", env)).toBe(false);
    expect(isPublicAppHost("127.0.0.1:3001", env)).toBe(false);
  });
  test("未設定・空なら常に false", () => {
    expect(isPublicAppHost("codeship-pub.vercel.app", {})).toBe(false);
    expect(isPublicAppHost("", { PUBLIC_APP_HOST: "" })).toBe(false);
    expect(isPublicAppHost("  ", { PUBLIC_APP_HOST: "  " })).toBe(false);
  });
  test("既定では process.env を読む", () => {
    vi.stubEnv("PUBLIC_APP_HOST", "pub.example");
    expect(isPublicAppHost("pub.example")).toBe(true);
  });
  test("本体のサイト（NEXT_PUBLIC_SITE_URL）と同じホストなら公開ホストとみなさず、1回だけ記録する", () => {
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    const env = { PUBLIC_APP_HOST: "codeship.vercel.app", NEXT_PUBLIC_SITE_URL: "https://CODESHIP.vercel.app" };
    expect(isPublicAppHost("codeship.vercel.app", env)).toBe(false);
    expect(isPublicAppHost("codeship.vercel.app", env)).toBe(false);
    expect(configuredPublicAppHost(env)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe("configuredPublicAppHost / publicProjectUrl", () => {
  test("設定された公開ホストを返す（未設定・空なら null）", () => {
    expect(configuredPublicAppHost({ PUBLIC_APP_HOST: " pub.example ", NEXT_PUBLIC_SITE_URL: "https://main.example" })).toBe(
      "pub.example",
    );
    expect(configuredPublicAppHost({ PUBLIC_APP_HOST: "pub.example" })).toBe("pub.example");
    expect(configuredPublicAppHost({ PUBLIC_APP_HOST: "  " })).toBeNull();
    expect(configuredPublicAppHost({})).toBeNull();
  });
  test("手元（127.0.0.1・localhost）は http、それ以外は https", () => {
    expect(publicProjectUrl("pub.example", PUBLIC_ID)).toBe(`https://pub.example/p/${PUBLIC_ID}/`);
    expect(publicProjectUrl("127.0.0.1:3000", PUBLIC_ID)).toBe(`http://127.0.0.1:3000/p/${PUBLIC_ID}/`);
    expect(publicProjectUrl("localhost:3000", PUBLIC_ID)).toBe(`http://localhost:3000/p/${PUBLIC_ID}/`);
    expect(publicProjectUrl("localhost", PUBLIC_ID)).toBe(`http://localhost/p/${PUBLIC_ID}/`);
    expect(publicProjectUrl("localhost.example.com", PUBLIC_ID)).toBe(`https://localhost.example.com/p/${PUBLIC_ID}/`);
  });
});

describe("parsePublicPath", () => {
  test.each([
    [`/p/${PUBLIC_ID}`, { kind: "redirect", publicId: PUBLIC_ID }],
    [`/p/${PUBLIC_ID}/`, { kind: "file", publicId: PUBLIC_ID, path: "" }],
    [`/p/${PUBLIC_ID}/style.css`, { kind: "file", publicId: PUBLIC_ID, path: "style.css" }],
    [`/p/${PUBLIC_ID}/lib/crypto.js`, { kind: "file", publicId: PUBLIC_ID, path: "lib/crypto.js" }],
    [`/p/${PUBLIC_ID}/a/../b.js`, { kind: "file", publicId: PUBLIC_ID, path: "a/../b.js" }],
    ["/p", null],
    ["/p/", null],
    ["/px/abc/", null],
    ["/login", null],
  ])("%s", (pathname, expected) => {
    expect(parsePublicPath(pathname)).toEqual(expected);
  });
});

describe("loadPublishedFile", () => {
  test("公開している版のファイルを、Content-Type つきで返す", async () => {
    expect(await loadPublishedFile(PUBLIC_ID, "index.html")).toEqual({
      body: "<!doctype html><p>公開した版</p>",
      contentType: "text/html; charset=utf-8",
    });
    expect(await loadPublishedFile(PUBLIC_ID, "style.css")).toEqual({
      body: "p{color:red}",
      contentType: "text/css; charset=utf-8",
    });
    expect(await loadPublishedFile(PUBLIC_ID, "lib/crypto.js")).toEqual({
      body: "export const x = 1;",
      contentType: "text/javascript; charset=utf-8",
    });
  });

  test("空のパスは index.html", async () => {
    expect((await loadPublishedFile(PUBLIC_ID, ""))?.body).toBe("<!doctype html><p>公開した版</p>");
  });

  test("公開していない・存在しない・版の無い ID は null", async () => {
    expect(await loadPublishedFile(UNPUBLISHED_ID, "index.html")).toBeNull();
    expect(await loadPublishedFile("XXXXXXXXXXXXXXXXXXXXXX", "index.html")).toBeNull();
    expect(await loadPublishedFile(NO_VERSION_ID, "index.html")).toBeNull();
  });

  test("ID の形が違うときは DB を引かずに null", async () => {
    for (const id of ["", "short", `${PUBLIC_ID}x`, "AbCdEfGhIjKlMnOpQrSt.-", "AbCdEfGhIjKlMnOpQrSt%2"]) {
      expect(await loadPublishedFile(id, "index.html"), id).toBeNull();
    }
    expect(fromCalls).toEqual([]);
  });

  test("版に無いファイルは null", async () => {
    expect(await loadPublishedFile(PUBLIC_ID, "nope.js")).toBeNull();
    // ほかのプロジェクトにあるファイルも引けない
    expect(await loadPublishedFile(PUBLIC_ID, "secret.js")).toBeNull();
  });

  test.each([
    "../index.html",
    "lib/../index.html",
    "%2e%2e/index.html",
    "%2E%2E/index.html",
    ".%2e/index.html",
    "lib%2Fcrypto.js",
    "lib%2fcrypto.js",
    "lib\\crypto.js",
    "..\\index.html",
    "lib//crypto.js",
    "/index.html",
    "//index.html",
    "./index.html",
    "lib/",
    "index.html/",
    "index.html?x=1",
    "index.html%00",
    "constructor",
    "__proto__",
    "a/b/c.js",
  ])("%j は null（プロジェクトの外やほかのファイルに出られない）", async (path) => {
    expect(await loadPublishedFile(PUBLIC_ID, path)).toBeNull();
  });

  test("中身が文字列でない・files が壊れているときは null", async () => {
    versions[0].files = { "index.html": 1 };
    expect(await loadPublishedFile(PUBLIC_ID, "index.html")).toBeNull();
    versions[0].files = null;
    expect(await loadPublishedFile(PUBLIC_ID, "index.html")).toBeNull();
  });
});

describe("GET /p/<publicId>/<path>", () => {
  const PUB = "pub.example";
  function get(pathname: string, host = PUB) {
    const url = `https://${host}${pathname}`;
    const req = new NextRequest(url, { headers: { host, cookie: "sb-access-token=secret" } });
    // Next.js は params（デコード済み）も渡すが、ハンドラーは使わない（生のパスを見る）
    return GET(req);
  }

  beforeEach(() => {
    vi.stubEnv("PUBLIC_APP_HOST", PUB);
  });

  test("index.html を返す（Content-Type・nosniff・no-referrer・no-store・sandbox、Set-Cookie なし）", async () => {
    const res = await get(`/p/${PUBLIC_ID}/index.html`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(SERVED_INDEX);
    expect(res.headers.get("content-security-policy")).toMatch(/^sandbox allow-scripts /);
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  test("/p/<id>/ は index.html", async () => {
    const res = await get(`/p/${PUBLIC_ID}/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(SERVED_INDEX);
  });

  test("フォルダの中の JS も返す", async () => {
    const res = await get(`/p/${PUBLIC_ID}/lib/crypto.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(await res.text()).toBe("export const x = 1;");
    expect(res.headers.get("content-security-policy")).toMatch(/^sandbox allow-scripts /);
    // sandbox の文書（オリジンが "null"）からモジュールとして読むので CORS が要る
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  test("ハンドラーに届く /p/<id>（末尾の / は Next.js が外す）は index.html。/p/<id>/ への 308 は proxy が返す", async () => {
    const res = await get(`/p/${PUBLIC_ID}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(SERVED_INDEX);
  });

  test("非公開・存在しない・版の無い ID・無いファイル・公開ホスト以外は、同じ 404", async () => {
    const responses = [
      await get(`/p/${UNPUBLISHED_ID}/`),
      await get("/p/XXXXXXXXXXXXXXXXXXXXXX/"),
      await get(`/p/${NO_VERSION_ID}/`),
      await get("/p/short/"),
      await get(`/p/${PUBLIC_ID}/nope.js`),
      await get(`/p/${PUBLIC_ID}/%2e%2e/index.html`),
      await get(`/p/${PUBLIC_ID}/lib%2Fcrypto.js`),
      await get(`/p/${PUBLIC_ID}/lib%5Ccrypto.js`),
      await get(`/p/${PUBLIC_ID}//index.html`),
      await get(`/p/${PUBLIC_ID}/index.html`, "codeship.example"),
      await get(`/p/${PUBLIC_ID}/`, "codeship.example"),
    ];
    const first = responses[0];
    const firstBody = await first.text();
    expect(firstBody).toBe(NOT_FOUND_BODY);
    for (const res of responses) {
      expect(res.status).toBe(404);
      expect(res.headers.get("set-cookie")).toBeNull();
      expect(res.headers.get("content-type")).toBe(first.headers.get("content-type"));
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    }
    for (const res of responses.slice(1)) expect(await res.text()).toBe(firstBody);
  });

  test("公開ホストが未設定なら 404", async () => {
    vi.stubEnv("PUBLIC_APP_HOST", "");
    const res = await get(`/p/${PUBLIC_ID}/index.html`);
    expect(res.status).toBe(404);
  });

  test("保存しただけの新しい版ではなく、公開した版を返す", async () => {
    const res = await get(`/p/${PUBLIC_ID}/`);
    expect(await res.text()).not.toContain("保存しただけ");
  });
});
