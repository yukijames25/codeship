import { beforeEach, describe, expect, test, vi } from "vitest";

const getUserIdOrNull = vi.fn<() => Promise<string | null>>();
const handleSubmission = vi.fn();
const createSubmissionDeps = vi.fn(() => ({ fake: true }));

vi.mock("@/lib/auth", () => ({ getUserIdOrNull }));
vi.mock("@/lib/submissions/handle", () => ({ handleSubmission }));
vi.mock("@/lib/submissions/supabase-deps", () => ({ createSubmissionDeps }));
const logError = vi.fn(async () => {});
vi.mock("@/lib/error-log", () => ({
  logError,
  errorDetail: (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e)),
}));

const route = await import("@/app/api/submissions/route");

function post(body: string, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/submissions", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost", ...headers },
    body,
  });
}

/** Content-Length を偽って申告するリクエスト（本文は小さい） */
function postWithDeclaredLength(length: string): Request {
  const req = post("{}");
  const headers = new Headers(req.headers);
  headers.set("content-length", length);
  return new Proxy(req, {
    get(target, prop) {
      if (prop === "headers") return headers;
      const v = Reflect.get(target, prop, target);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

beforeEach(() => {
  getUserIdOrNull.mockReset();
  getUserIdOrNull.mockResolvedValue("user-1");
  handleSubmission.mockReset();
  createSubmissionDeps.mockClear();
  logError.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/submissions", () => {
  test("キャッシュしない（dynamic）", () => {
    expect(route.dynamic).toBe("force-dynamic");
  });

  test("maxDuration は 60（考察の AI 採点を待てるように）", () => {
    expect(route.maxDuration).toBe(60);
  });

  test("セッションが無ければ 401 で、処理しない", async () => {
    getUserIdOrNull.mockResolvedValue(null);
    const res = await route.POST(post("{}"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: "ログインしてください" });
    expect(handleSubmission).not.toHaveBeenCalled();
  });

  test("JSON でなければ 400", async () => {
    const res = await route.POST(post("not json"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ message: "提出内容が大きすぎるか、形が正しくありません" });
    expect(handleSubmission).not.toHaveBeenCalled();
  });

  test("セッションの userId と本文をそのまま handleSubmission に渡し、結果を返す", async () => {
    handleSubmission.mockResolvedValue({ status: 201, body: { id: "s1", createdAt: "t", result: { score: 1 } } });
    const res = await route.POST(post(JSON.stringify({ userId: "attacker", a: 1 })));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "s1", createdAt: "t", result: { score: 1 } });
    expect(handleSubmission).toHaveBeenCalledWith({ fake: true }, "user-1", { userId: "attacker", a: 1 });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("予期しないエラーは 500 で、中身を漏らさない", async () => {
    handleSubmission.mockRejectedValue(new Error("db password is hunter2"));
    const res = await route.POST(post("{}"));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ message: "提出を保存できませんでした。もう一度試してください" });
    expect(text).not.toContain("hunter2");
  });

  test("セッションの確認で失敗しても 500", async () => {
    getUserIdOrNull.mockRejectedValue(new Error("env missing"));
    const res = await route.POST(post("{}"));
    expect(res.status).toBe(500);
  });

  test("本文が 4,000,000 文字を超えたら 400（処理しない）", async () => {
    const res = await route.POST(post(JSON.stringify({ a: "x".repeat(4_000_000) })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ message: "提出内容が大きすぎるか、形が正しくありません" });
    expect(handleSubmission).not.toHaveBeenCalled();
  });

  test("Content-Length が 4,000,000 を超えると申告されたら、読む前に 400", async () => {
    const res = await route.POST(postWithDeclaredLength("4000001"));
    expect(res.status).toBe(400);
    expect(handleSubmission).not.toHaveBeenCalled();
  });

  test("4,000,000 文字ちょうどまでは受け付ける", async () => {
    handleSubmission.mockResolvedValue({ status: 400, body: { message: "x" } });
    const body = JSON.stringify({ a: "" });
    const res = await route.POST(post(JSON.stringify({ a: "x".repeat(4_000_000 - body.length) })));
    expect(res.status).toBe(400);
    expect(handleSubmission).toHaveBeenCalledTimes(1);
  });

  test.each([["text/plain"], ["application/x-www-form-urlencoded"], ["multipart/form-data; boundary=x"]])(
    "Content-Type が %s なら 415",
    async (type) => {
      const res = await route.POST(post("{}", { "content-type": type }));
      expect(res.status).toBe(415);
      expect(await res.json()).toEqual({ message: "提出内容の形が正しくありません" });
      expect(handleSubmission).not.toHaveBeenCalled();
    },
  );

  test("Content-Type が application/json; charset=utf-8 なら通す", async () => {
    handleSubmission.mockResolvedValue({ status: 404, body: { message: "課題が見つかりません" } });
    const res = await route.POST(post("{}", { "content-type": "application/json; charset=utf-8" }));
    expect(res.status).toBe(404);
  });

  test.each([["https://evil.example"], ["http://localhost.evil.example"], ["null"]])(
    "Origin（%s）が Host と違えば 403",
    async (origin) => {
      const res = await route.POST(post("{}", { origin }));
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ message: "不正なリクエストです" });
      expect(getUserIdOrNull).not.toHaveBeenCalled();
      expect(handleSubmission).not.toHaveBeenCalled();
    },
  );

  test("Origin が Host と同じなら通す", async () => {
    handleSubmission.mockResolvedValue({ status: 404, body: { message: "課題が見つかりません" } });
    const res = await route.POST(post("{}", { origin: "http://localhost" }));
    expect(res.status).toBe(404);
  });

  test("Origin が x-forwarded-host（先頭の値）と同じなら、Host が違っても通す", async () => {
    handleSubmission.mockResolvedValue({ status: 404, body: { message: "課題が見つかりません" } });
    const res = await route.POST(
      post("{}", {
        origin: "https://codeship-ten.vercel.app",
        host: "internal.local",
        "x-forwarded-host": "codeship-ten.vercel.app, other.example",
      }),
    );
    expect(res.status).toBe(404);
  });

  test("Origin が x-forwarded-host とも Host とも違えば 403", async () => {
    const res = await route.POST(
      post("{}", { origin: "https://evil.example", host: "internal.local", "x-forwarded-host": "codeship-ten.vercel.app" }),
    );
    expect(res.status).toBe(403);
  });
});

describe("POST /api/submissions: 失敗の記録（error_logs）", () => {
  test("500 のときは、学習者と例外の名前・文を submission として記録する", async () => {
    handleSubmission.mockRejectedValue(new Error("提出を保存できませんでした: 57014 timeout"));
    const res = await route.POST(post("{}"));
    expect(res.status).toBe(500);
    expect(logError).toHaveBeenCalledWith("user-1", "submission", "Error: 提出を保存できませんでした: 57014 timeout");
  });

  test("セッションの確認で失敗したときは、学習者なしで記録する", async () => {
    getUserIdOrNull.mockRejectedValue(new Error("env missing"));
    expect((await route.POST(post("{}"))).status).toBe(500);
    expect(logError).toHaveBeenCalledWith(null, "submission", "Error: env missing");
  });

  test("うまくいったとき・断ったときは記録しない", async () => {
    handleSubmission.mockResolvedValue({ status: 429, body: { message: "x" } });
    await route.POST(post("{}"));
    await route.POST(post("not json"));
    expect(logError).not.toHaveBeenCalled();
  });
});
