import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { requestHint } from "@/lib/hint/client";
import type { HintInput } from "@/lib/hint/prompt";

const input: HintInput = {
  question: "全部書いて",
  files: { "main.js": "let a = 1;" },
  openPath: "main.js",
  history: [],
  learnedScope: "基礎期: x",
};
const env = { GROQ_API_KEY: "test-key" };
const hint = "「addEventListener」で調べてみましょう。";
const codey = ["```js", "a();", "b();", "c();", "d();", "e();", "```"].join("\n");

function res(content: string, status = 200) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
}

describe("requestHint", () => {
  it("キーが無ければ fetch しない", async () => {
    const f = vi.fn();
    const r = await requestHint(input, { fetch: f as unknown as typeof fetch, env: {} });
    expect(r).toEqual({ ok: false, reason: "no_key", rejected: [] });
    expect(f).not.toHaveBeenCalled();
  });

  it("コードが少なければそのまま返す", async () => {
    const f = vi.fn().mockResolvedValue(res(hint));
    const r = await requestHint(input, { fetch: f, env: { ...env, AI_REVIEW_MODEL: "m1" } });
    expect(r).toEqual({ ok: true, text: hint, rejected: [], model: "m1" });
    expect(f).toHaveBeenCalledTimes(1);
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body.model).toBe("m1");
    expect(body.messages[0].role).toBe("system");
    expect(f.mock.calls[0][1].headers.Authorization).toBe("Bearer test-key");
  });

  it("コードが多ければ 1 回だけ作り直し、弾いた文を返す", async () => {
    const f = vi.fn().mockResolvedValueOnce(res(codey)).mockResolvedValueOnce(res(hint));
    const r = await requestHint(input, { fetch: f, env });
    expect(r).toMatchObject({ ok: true, text: hint, rejected: [codey] });
    expect(f).toHaveBeenCalledTimes(2);
    const msgs = JSON.parse(f.mock.calls[1][1].body).messages as { role: string; content: string }[];
    expect(msgs[msgs.length - 2]).toEqual({ role: "assistant", content: codey });
    expect(msgs[msgs.length - 1].role).toBe("user");
    expect(msgs[msgs.length - 1].content).toContain("コードが多すぎ");
  });

  it("2 回とも弾かれると code_only と弾いた 2 つの文（3 回目は呼ばない）", async () => {
    const codey2 = codey.replace("a();", "z();");
    const f = vi.fn().mockResolvedValueOnce(res(codey)).mockResolvedValueOnce(res(codey2));
    const r = await requestHint(input, { fetch: f, env });
    expect(r).toEqual({ ok: false, reason: "code_only", rejected: [codey, codey2] });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("429 → rate_limited（作り直さない）", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 429 }));
    const r = await requestHint(input, { fetch: f, env });
    expect(r).toEqual({ ok: false, reason: "rate_limited", rejected: [] });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("作り直しで 429 なら rate_limited と 1 回目の弾いた文", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(res(codey))
      .mockResolvedValueOnce(new Response("", { status: 429 }));
    const r = await requestHint(input, { fetch: f, env });
    expect(r).toEqual({ ok: false, reason: "rate_limited", rejected: [codey] });
  });

  it("HTTP エラー・例外・空の応答は error", async () => {
    for (const f of [
      vi.fn().mockResolvedValue(new Response("", { status: 500 })),
      vi.fn().mockRejectedValue(new Error("boom")),
      vi.fn().mockResolvedValue(res("   ")),
    ]) {
      const r = await requestHint(input, { fetch: f, env });
      expect(r).toEqual({ ok: false, reason: "error", rejected: [] });
    }
  });

  it("URL は env から", async () => {
    const f = vi.fn().mockResolvedValue(res(hint));
    await requestHint(input, { fetch: f, env: { ...env, AI_REVIEW_URL: "https://example.test/chat" } });
    expect(f.mock.calls[0][0]).toBe("https://example.test/chat");
  });
});
