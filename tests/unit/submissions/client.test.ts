import { describe, expect, test, vi } from "vitest";
import { postSubmission } from "@/lib/submissions/client";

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
