import { beforeEach, describe, expect, test, vi } from "vitest";
import { HINT_QUESTION_MAX } from "@/config/limits";
import { BAD_REQUEST, QUESTION_TOO_LONG, SEND_FAILED, SESSION_EXPIRED } from "@/lib/hint/messages";

const getUserIdOrNull = vi.fn<() => Promise<string | null>>();
const askHint = vi.fn();

vi.mock("@/lib/auth", () => ({ getUserIdOrNull }));
vi.mock("@/lib/hint/ask", () => ({ askHint }));

const route = await import("@/app/api/hint/route");

const CONV = "11111111-1111-4111-8111-111111111111";

function post(body: string, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/hint", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost", ...headers },
    body,
  });
}

beforeEach(() => {
  getUserIdOrNull.mockReset();
  getUserIdOrNull.mockResolvedValue("user-1");
  askHint.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/hint", () => {
  test("キャッシュせず、制限時間は 60 秒", () => {
    expect(route.dynamic).toBe("force-dynamic");
    expect(route.maxDuration).toBe(60);
  });

  test("ログインしていなければ 401（ok: false）で、相談しない", async () => {
    getUserIdOrNull.mockResolvedValue(null);
    const res = await route.POST(post(JSON.stringify({ question: "q" })));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, message: SESSION_EXPIRED });
    expect(askHint).not.toHaveBeenCalled();
  });

  test("JSON でない・形がちがう本文は 400（ok: false、中身の詳しいことは出さない）", async () => {
    const bodies = [
      "not json",
      "{",
      "null",
      "[]",
      JSON.stringify({}),
      JSON.stringify({ question: 1 }),
      JSON.stringify({ question: "q", openPath: 3 }),
      JSON.stringify({ question: "q", conversationId: {} }),
    ];
    for (const body of bodies) {
      const res = await route.POST(post(body));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ ok: false, message: BAD_REQUEST });
    }
    expect(askHint).not.toHaveBeenCalled();
  });

  test("JSON 以外の Content-Type・大きすぎる本文は 400", async () => {
    const res = await route.POST(post(JSON.stringify({ question: "q" }), { "content-type": "text/plain" }));
    expect(res.status).toBe(400);
    const big = await route.POST(post(JSON.stringify({ question: "q", openPath: "x".repeat(30_000) })));
    expect(big.status).toBe(400);
    expect(askHint).not.toHaveBeenCalled();
  });

  test("ほかのサイトからは 403", async () => {
    const res = await route.POST(post(JSON.stringify({ question: "q" }), { origin: "https://evil.example" }));
    expect(res.status).toBe(403);
    expect((await res.json()).ok).toBe(false);
    expect(askHint).not.toHaveBeenCalled();
  });

  test("長すぎる質問は 400（質問は 1000 文字まで）", async () => {
    const res = await route.POST(post(JSON.stringify({ question: "あ".repeat(HINT_QUESTION_MAX + 1) })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, message: QUESTION_TOO_LONG });
    expect(askHint).not.toHaveBeenCalled();
  });

  test("askHint の結果を、成功も ok: false もそのまま 200 で返す", async () => {
    const ok = { ok: true, conversationId: CONV, answer: "ヒント", remaining: 29 };
    askHint.mockResolvedValueOnce(ok);
    const res = await route.POST(
      post(JSON.stringify({ question: " q ", openPath: "app.js", conversationId: CONV }), { origin: "http://localhost" }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual(ok);
    expect(askHint).toHaveBeenCalledWith({ question: " q ", openPath: "app.js", conversationId: CONV });

    const fail = { ok: false, message: "ヒントにできませんでした。聞き方を変えてみてください", remaining: 28, conversationId: CONV };
    askHint.mockResolvedValueOnce(fail);
    const res2 = await route.POST(post(JSON.stringify({ question: "q" })));
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual(fail);
    // 無い openPath・conversationId は null にして渡す
    expect(askHint).toHaveBeenLastCalledWith({ question: "q", openPath: null, conversationId: null });
  });

  test("企画などの相談は phase を付けて askHint に渡す。phase が文字列でなければ 400", async () => {
    askHint.mockResolvedValueOnce({ ok: true, conversationId: CONV, answer: "問い", remaining: 29 });
    const res = await route.POST(post(JSON.stringify({ question: "q", openPath: null, conversationId: null, phase: "plan" })));
    expect(res.status).toBe(200);
    expect(askHint).toHaveBeenCalledWith({ question: "q", openPath: null, conversationId: null, phase: "plan" });

    const bad = await route.POST(post(JSON.stringify({ question: "q", phase: 1 })));
    expect(bad.status).toBe(400);
    expect(askHint).toHaveBeenCalledTimes(1);
  });

  test("例外は 500 で、スタックを返さない", async () => {
    askHint.mockRejectedValueOnce(new Error("secret stack"));
    const res = await route.POST(post(JSON.stringify({ question: "q" })));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ok: false, message: SEND_FAILED });
    expect(text).not.toContain("secret");
  });
});
