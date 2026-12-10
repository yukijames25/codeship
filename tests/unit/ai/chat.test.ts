import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { chatJson, type ChatMessage } from "@/lib/ai/chat";

const messages: ChatMessage[] = [
  { role: "system", content: "s" },
  { role: "user", content: "u" },
];
const opts = {
  url: "https://example.test/chat",
  model: "test-model",
  key: "test-key",
  temperature: 0.1,
  timeoutMs: 1_000,
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

describe("chatJson", () => {
  test("200 の本文を text で返し、usage.total_tokens を totalTokens に入れる", async () => {
    const f = vi.fn().mockResolvedValue(
      json({ choices: [{ message: { content: "{}" } }], usage: { total_tokens: 1234 } }),
    );
    const r = await chatJson(messages, { ...opts, fetch: f });
    expect(r).toEqual({ kind: "text", text: "{}", totalTokens: 1234 });

    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(opts.url);
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-key");
    expect(headers["Content-Type"]).toBe("application/json");
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({
      model: "test-model",
      messages,
      temperature: 0.1,
      response_format: { type: "json_object" },
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  test("usage が無ければ totalTokens を付けない", async () => {
    const f = vi.fn().mockResolvedValue(json({ choices: [{ message: { content: "{}" } }] }));
    const r = await chatJson(messages, { ...opts, fetch: f });
    expect(r).toEqual({ kind: "text", text: "{}" });
  });

  test("429 で retry-after: 30 → rate_limited / minute、3600 → day", async () => {
    const minute = vi.fn().mockResolvedValue(json({}, 429, { "retry-after": "30" }));
    expect(await chatJson(messages, { ...opts, fetch: minute })).toEqual({
      kind: "rate_limited",
      scope: "minute",
    });
    const day = vi.fn().mockResolvedValue(json({}, 429, { "retry-after": "3600" }));
    expect(await chatJson(messages, { ...opts, fetch: day })).toEqual({
      kind: "rate_limited",
      scope: "day",
    });
  });

  test("500 → error、fetch の例外 → error、TimeoutError・AbortError → timeout", async () => {
    const e500 = vi.fn().mockResolvedValue(json({}, 500));
    expect(await chatJson(messages, { ...opts, fetch: e500 })).toEqual({ kind: "error" });

    const thrown = vi.fn().mockRejectedValue(new Error("network"));
    expect(await chatJson(messages, { ...opts, fetch: thrown })).toEqual({ kind: "error" });

    const timeout = vi.fn().mockRejectedValue(new DOMException("t", "TimeoutError"));
    expect(await chatJson(messages, { ...opts, fetch: timeout })).toEqual({ kind: "timeout" });

    const abort = vi.fn().mockRejectedValue(new DOMException("a", "AbortError"));
    expect(await chatJson(messages, { ...opts, fetch: abort })).toEqual({ kind: "timeout" });
  });

  test("content が文字列でない → error", async () => {
    const f = vi.fn().mockResolvedValue(json({ choices: [{ message: { content: 1 } }] }));
    expect(await chatJson(messages, { ...opts, fetch: f })).toEqual({ kind: "error" });
    const none = vi.fn().mockResolvedValue(json({}));
    expect(await chatJson(messages, { ...opts, fetch: none })).toEqual({ kind: "error" });
  });
});
