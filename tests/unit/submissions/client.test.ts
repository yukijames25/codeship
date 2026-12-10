import { describe, expect, test, vi } from "vitest";
import { NETWORK_ERROR_MESSAGE, postReflectionRetry, postSubmission, SESSION_EXPIRED_MESSAGE } from "@/lib/submissions/client";

const body = {
  assignmentId: "a",
  html: "",
  css: "",
  js: "",
  reflection: "",
  run: { logs: [], errors: [], bodyText: "", timedOut: false },
};
const result = { judgments: [], score: 10, maxScore: 10, status: "graded" as const };

function respond(status: number, json: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(json), { status }));
}

describe("postSubmission", () => {
  test("201 なら提出結果を返す", async () => {
    const fetchFn = respond(201, { id: "s1", createdAt: "2026-12-03T00:00:00Z", result });
    const out = await postSubmission(body, fetchFn);
    expect(out).toEqual({ ok: true, submission: { id: "s1", createdAt: "2026-12-03T00:00:00Z", result } });
    expect(fetchFn).toHaveBeenCalledWith("/api/submissions", expect.objectContaining({ method: "POST" }));
  });

  test("201 の本文に reflectionAi があれば一緒に返す", async () => {
    const reflectionAi = { kind: "retry", canRetry: true };
    const fetchFn = respond(201, { id: "s1", createdAt: "2026-12-03T00:00:00Z", result, reflectionAi });
    const out = await postSubmission(body, fetchFn);
    expect(out).toEqual({
      ok: true,
      submission: { id: "s1", createdAt: "2026-12-03T00:00:00Z", result, reflectionAi },
    });
  });

  test("run.dom をそのまま送る", async () => {
    const dom = {
      selectorCounts: [{ selector: "h1", count: 2 }],
      cssDecls: [{ selector: "h1", property: "color", value: "red" }],
    };
    const fetchFn = respond(201, { id: "s1", createdAt: "2026-12-03T00:00:00Z", result });
    await postSubmission({ ...body, run: { ...body.run, dom } }, fetchFn);
    const sent = JSON.parse((fetchFn.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(sent.run.dom).toEqual(dom);
  });

  test("エラーならサーバーのメッセージを返す", async () => {
    const out = await postSubmission(body, respond(429, { message: "上限です" }));
    expect(out).toEqual({ ok: false, message: "上限です" });
  });

  test("通信エラーなら通信状態を確かめるメッセージ", async () => {
    const out = await postSubmission(
      body,
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    expect(out).toEqual({ ok: false, message: "提出できませんでした。通信状態を確かめてもう一度試してください" });
  });

  test("JSON でない応答も通信エラーと同じメッセージ", async () => {
    const out = await postSubmission(body, vi.fn(async () => new Response("<html>", { status: 502 })));
    expect(out).toEqual({ ok: false, message: "提出できませんでした。通信状態を確かめてもう一度試してください" });
  });

  test("ログイン画面へリダイレクトされたらログイン切れのメッセージ", async () => {
    const res = new Response("<html>login</html>", { status: 200 });
    Object.defineProperty(res, "redirected", { value: true });
    Object.defineProperty(res, "url", { value: "https://codeship.example/login" });
    const out = await postSubmission(body, vi.fn(async () => res));
    expect(out).toEqual({ ok: false, message: "ログインが切れました。もう一度ログインしてください" });
  });

  test("ログイン画面以外へのリダイレクトは通信エラーと同じメッセージ", async () => {
    const res = new Response(JSON.stringify({ id: "x" }), { status: 200 });
    Object.defineProperty(res, "redirected", { value: true });
    Object.defineProperty(res, "url", { value: "https://codeship.example/somewhere" });
    const out = await postSubmission(body, vi.fn(async () => res));
    expect(out).toEqual({ ok: false, message: "提出できませんでした。通信状態を確かめてもう一度試してください" });
  });
});

describe("postReflectionRetry", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const reflectionAi = { kind: "judged_ai", canRetry: false };

  test("200 → ok で result と reflectionAi を返す。その提出の再採点の API を POST で呼ぶ", async () => {
    const fetchFn = respond(200, { result, reflectionAi });
    const out = await postReflectionRetry(id, fetchFn);
    expect(out).toEqual({ ok: true, result, reflectionAi });
    expect(fetchFn).toHaveBeenCalledWith(
      `/api/submissions/${id}/reflection`,
      expect.objectContaining({ method: "POST", cache: "no-store" }),
    );
  });

  test.each([409, 429, 404])("%s → サーバーの message", async (status) => {
    const out = await postReflectionRetry(id, respond(status, { message: `文 ${status}` }));
    expect(out).toEqual({ ok: false, message: `文 ${status}` });
  });

  test("断りの本文の reason を返す（知っている値だけ）", async () => {
    const out = await postReflectionRetry(id, respond(429, { message: "文", reason: "cooldown" }));
    expect(out).toEqual({ ok: false, message: "文", reason: "cooldown" });
    const unknown = await postReflectionRetry(id, respond(409, { message: "文", reason: "something_new" }));
    expect(unknown).toEqual({ ok: false, message: "文" });
    const notString = await postReflectionRetry(id, respond(404, { message: "文", reason: 1 }));
    expect(notString).toEqual({ ok: false, message: "文" });
  });

  test("500 は reason があっても読まない（ボタンを残す）", async () => {
    const out = await postReflectionRetry(id, respond(500, { message: "文", reason: "daily_cap" }));
    expect(out).toEqual({ ok: false, message: "文" });
  });

  test("200 でも形がちがえば通信エラーの文", async () => {
    const out = await postReflectionRetry(id, respond(200, { result }));
    expect(out).toEqual({ ok: false, message: NETWORK_ERROR_MESSAGE });
  });

  test("通信エラー → NETWORK_ERROR_MESSAGE", async () => {
    const out = await postReflectionRetry(
      id,
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    expect(out).toEqual({ ok: false, message: NETWORK_ERROR_MESSAGE });
  });

  test("ログイン画面に着いた → SESSION_EXPIRED_MESSAGE", async () => {
    const res = new Response("<html>login</html>", { status: 200 });
    Object.defineProperty(res, "redirected", { value: true });
    Object.defineProperty(res, "url", { value: "https://codeship.example/login" });
    const out = await postReflectionRetry(id, vi.fn(async () => res));
    expect(out).toEqual({ ok: false, message: SESSION_EXPIRED_MESSAGE });
  });
});
