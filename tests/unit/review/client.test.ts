import { describe, expect, it, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { requestReview } from "@/lib/review/client";
import type { ReviewInput } from "@/lib/review/prompt";

const input: ReviewInput = {
  phaseTitle: "企画",
  purpose: "p",
  criteria: [{ id: "c1", title: "t", looks_for: "l", good_example: "g", bad_example: "b" }],
  remainingDays: null,
  scope: { basics: [], development: [] },
  previous: null,
  body: "本文",
};
const good = {
  criteria: [{ id: "c1", verdict: "ok", reason: "よいです。" }],
  summary: "よいです。",
};
const env = { GROQ_API_KEY: "test-key" };

function res(content: string, status = 200) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
}
const goodRes = () => res(JSON.stringify(good));

describe("requestReview", () => {
  it("キーが無ければ fetch しない", async () => {
    const f = vi.fn();
    const r = await requestReview(input, { fetch: f as unknown as typeof fetch, env: {} });
    expect(r).toMatchObject({ status: "unavailable", reason: "no_key" });
    expect(f).toHaveBeenCalledTimes(0);
  });

  it("正しい応答なら ok と model を返す", async () => {
    const f = vi.fn().mockResolvedValue(goodRes());
    const r = await requestReview(input, { fetch: f, env });
    expect(r).toEqual({ status: "ok", result: good, model: "openai/gpt-oss-120b" });
    const r2 = await requestReview(input, {
      fetch: vi.fn().mockResolvedValue(goodRes()),
      env: { ...env, AI_REVIEW_MODEL: "custom-model" },
    });
    expect(r2).toMatchObject({ status: "ok", model: "custom-model" });
  });

  it("1回目が崩れていれば作り直し、2回目が正しければ ok", async () => {
    const f = vi.fn().mockResolvedValueOnce(res("broken")).mockResolvedValueOnce(goodRes());
    const r = await requestReview(input, { fetch: f, env });
    expect(r.status).toBe("ok");
    expect(f).toHaveBeenCalledTimes(2);
    const body2 = JSON.parse(f.mock.calls[1][1].body);
    expect(JSON.stringify(body2.messages)).toContain("broken");
  });

  it("2回とも崩れていれば invalid", async () => {
    const f = vi.fn().mockImplementation(async () => res("broken"));
    const r = await requestReview(input, { fetch: f, env });
    expect(r).toMatchObject({ status: "unavailable", reason: "invalid" });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("429 なら rate_limited で作り直さない", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 429 }));
    const r = await requestReview(input, { fetch: f, env });
    expect(r).toMatchObject({ status: "unavailable", reason: "rate_limited", scope: "minute" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("429 の retry-after が長ければ scope は day", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 429, headers: { "retry-after": "5400" } }));
    const r = await requestReview(input, { fetch: f, env });
    expect(r).toMatchObject({ status: "unavailable", reason: "rate_limited", scope: "day" });
  });

  it("その他の HTTP エラーは error", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 500 }));
    const r = await requestReview(input, { fetch: f, env });
    expect(r).toMatchObject({ status: "unavailable", reason: "error" });
  });

  it("fetch が例外なら error", async () => {
    const f = vi.fn().mockRejectedValue(new Error("boom"));
    const r = await requestReview(input, { fetch: f, env });
    expect(r).toMatchObject({ status: "unavailable", reason: "error" });
  });

  it("URL とキーは env から", async () => {
    const f = vi.fn().mockResolvedValue(goodRes());
    await requestReview(input, { fetch: f, env: { ...env, AI_REVIEW_URL: "https://example.test/chat" } });
    expect(f.mock.calls[0][0]).toBe("https://example.test/chat");
    const init = f.mock.calls[0][1];
    expect(init.headers.Authorization).toBe("Bearer test-key");
    const body = JSON.parse(init.body);
    expect(body.temperature).toBe(0.2);
    expect(body.response_format).toEqual({ type: "json_object" });
  });
});

describe("reviewConfig のキー", () => {
  test("前後の空白と改行を取りのぞく", async () => {
    const { reviewConfig } = await import("@/lib/review/client");
    expect(reviewConfig({ GROQ_API_KEY: "  gsk_abc\n" }).key).toBe("gsk_abc");
  });
  test("空白だけなら設定なし", async () => {
    const { reviewConfig } = await import("@/lib/review/client");
    expect(reviewConfig({ GROQ_API_KEY: " \n" }).key).toBeUndefined();
  });
});

describe("requestReview の時間予算", () => {
  const timeoutErr = () => Object.assign(new Error("t"), { name: "TimeoutError" });
  const timedOut = { status: "unavailable", reason: "timeout" };

  it("1 回目が時間切れなら timeout を返し、投げない", async () => {
    const f = vi.fn().mockRejectedValue(timeoutErr());
    const r = await requestReview(input, { fetch: f as unknown as typeof fetch, env });
    expect(r).toMatchObject(timedOut);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("2 回目は残り時間までしか待たない", async () => {
    vi.useFakeTimers();
    try {
      const spy = vi.spyOn(AbortSignal, "timeout");
      const f = vi
        .fn()
        .mockImplementationOnce(async () => {
          vi.advanceTimersByTime(30_000);
          return res("not json");
        })
        .mockRejectedValueOnce(timeoutErr());
      const r = await requestReview(input, { fetch: f as unknown as typeof fetch, env });
      expect(f).toHaveBeenCalledTimes(2);
      expect(spy.mock.calls.map((c) => c[0])).toEqual([30_000, 15_000]);
      expect(r).toMatchObject(timedOut);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it("AbortError も時間切れとして扱う", async () => {
    const f = vi.fn().mockRejectedValue(Object.assign(new Error("a"), { name: "AbortError" }));
    expect(await requestReview(input, { fetch: f as unknown as typeof fetch, env })).toMatchObject(timedOut);
  });

  it("時間切れ以外の例外は error のまま", async () => {
    const f = vi.fn().mockRejectedValue(new TypeError("network"));
    expect(await requestReview(input, { fetch: f as unknown as typeof fetch, env })).toMatchObject({
      status: "unavailable",
      reason: "error",
    });
  });

  it("2 回目の呼び出し前に予算が尽きていたら fetch しない", async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn().mockImplementationOnce(async () => {
        vi.advanceTimersByTime(46_000);
        return res("not json");
      });
      const r = await requestReview(input, { fetch: f as unknown as typeof fetch, env });
      expect(r).toMatchObject(timedOut);
      expect(f).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("残りが 3 秒未満なら 2 回目を呼ばない", async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn().mockImplementationOnce(async () => {
        vi.advanceTimersByTime(43_000);
        return res("not json");
      });
      const r = await requestReview(input, { fetch: f as unknown as typeof fetch, env });
      expect(r).toMatchObject(timedOut);
      expect(f).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
