import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { requestHint, requestPhaseConsult } from "@/lib/hint/client";
import type { HintInput, PhaseConsultInput } from "@/lib/hint/prompt";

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

  it("AI_HINT_MODEL があれば、ヒントだけそのモデルを使う（空白だけなら使わない）", async () => {
    const f = vi.fn().mockResolvedValue(res(hint));
    const r = await requestHint(input, { fetch: f, env: { ...env, AI_REVIEW_MODEL: "m1", AI_HINT_MODEL: "h1" } });
    expect(r).toEqual({ ok: true, text: hint, rejected: [], model: "h1" });
    expect(JSON.parse(f.mock.calls[0][1].body).model).toBe("h1");
    const g = vi.fn().mockResolvedValue(res(hint));
    await requestHint(input, { fetch: g, env: { ...env, AI_REVIEW_MODEL: "m1", AI_HINT_MODEL: "  " } });
    expect(JSON.parse(g.mock.calls[0][1].body).model).toBe("m1");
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
    // 1分の上限に収めるため、作り直しにはファイルを入れず、質問と 1 回目の答えだけ
    expect(msgs.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(msgs[1].content).toContain("<<<質問ここから>>>");
    expect(msgs[1].content).not.toContain("<<<ファイルここから>>>");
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
    expect(r).toEqual({ ok: false, reason: "rate_limited", scope: "minute", rejected: [] });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("429 の retry-after が長ければ（1 日の枠を使い切った）scope は day", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 429, headers: { "retry-after": "5400" } }));
    const r = await requestHint(input, { fetch: f, env });
    expect(r).toEqual({ ok: false, reason: "rate_limited", scope: "day", rejected: [] });
    const g = vi.fn().mockResolvedValue(new Response("", { status: 429, headers: { "retry-after": "12" } }));
    expect(await requestHint(input, { fetch: g, env })).toEqual({
      ok: false,
      reason: "rate_limited",
      scope: "minute",
      rejected: [],
    });
  });

  it("作り直しで 429 なら rate_limited と 1 回目の弾いた文", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(res(codey))
      .mockResolvedValueOnce(new Response("", { status: 429 }));
    const r = await requestHint(input, { fetch: f, env });
    expect(r).toEqual({ ok: false, reason: "rate_limited", scope: "minute", rejected: [codey] });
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

  /** signal が止めるまで返らない fetch（止まったら本物の fetch と同じく AbortSignal の reason で reject） */
  function hanging() {
    return (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
  }

  it("全体の制限時間を超えると timeout（作り直しも同じ締め切りで止まる）", async () => {
    const f = vi.fn().mockResolvedValueOnce(res(codey)).mockImplementationOnce(hanging());
    const start = Date.now();
    const r = await requestHint(input, { fetch: f, env, budgetMs: 150, minCallMs: 10 });
    expect(r).toEqual({ ok: false, reason: "timeout", rejected: [codey] });
    expect(f).toHaveBeenCalledTimes(2);
    expect(Date.now() - start).toBeLessThan(2_000);
    const signal = f.mock.calls[1][1].signal as AbortSignal;
    expect(signal.aborted).toBe(true);
  });

  it("1 回目で制限時間を超えても timeout", async () => {
    const f = vi.fn().mockImplementationOnce(hanging());
    const r = await requestHint(input, { fetch: f, env, budgetMs: 100, minCallMs: 10 });
    expect(r).toEqual({ ok: false, reason: "timeout", rejected: [] });
  });

  it("残りが短ければ作り直しを頼まずに timeout", async () => {
    let now = 1_000_000;
    const spy = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const f = vi.fn().mockImplementationOnce(async () => {
        now += 43_000; // 1 回目に 43 秒かかった → 残り 2 秒
        return res(codey);
      });
      const r = await requestHint(input, { fetch: f, env });
      expect(r).toEqual({ ok: false, reason: "timeout", rejected: [codey] });
      expect(f).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("作り直しの制限時間は全体の残りに縮む", async () => {
    let now = 1_000_000;
    const spy = vi.spyOn(Date, "now").mockImplementation(() => now);
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      const f = vi
        .fn()
        .mockImplementationOnce(async () => {
          now += 29_000;
          return res(codey);
        })
        .mockResolvedValueOnce(res(hint));
      const r = await requestHint(input, { fetch: f, env });
      expect(r).toMatchObject({ ok: true, text: hint });
      expect(timeout.mock.calls.map((c) => c[0])).toEqual([30_000, 16_000]);
    } finally {
      spy.mockRestore();
      timeout.mockRestore();
    }
  });

  it("既定の全体の制限時間は 60 秒より十分短い", async () => {
    const { HINT_TOTAL_BUDGET_MS } = await import("@/lib/hint/client");
    expect(HINT_TOTAL_BUDGET_MS).toBeLessThanOrEqual(50_000);
    const f = vi.fn().mockResolvedValue(res(hint));
    await requestHint(input, { fetch: f, env });
    const signal = f.mock.calls[0][1].signal as AbortSignal;
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("URL は env から", async () => {
    const f = vi.fn().mockResolvedValue(res(hint));
    await requestHint(input, { fetch: f, env: { ...env, AI_REVIEW_URL: "https://example.test/chat" } });
    expect(f.mock.calls[0][0]).toBe("https://example.test/chat");
  });
});

describe("requestPhaseConsult（企画などの相談）", () => {
  const phaseInput: PhaseConsultInput = {
    question: "企画を全部書いて",
    phase: { title: "企画", purpose: "目的", criteria: ["基準1"] },
    draft: "# 企画",
    history: [],
    learnedScope: "基礎期: x",
    remainingDays: "残り 10 日",
  };
  const answer = "まず、誰が一番困っているかを一文で書けますか？";

  it("キーが無ければ fetch しない", async () => {
    const f = vi.fn();
    expect(await requestPhaseConsult(phaseInput, { fetch: f as unknown as typeof fetch, env: {} })).toEqual({
      ok: false,
      reason: "no_key",
      rejected: [],
    });
    expect(f).not.toHaveBeenCalled();
  });

  it("相談用の指示と保存した文章を送り、短い答えはそのまま返す", async () => {
    const f = vi.fn().mockResolvedValue(res(answer));
    const r = await requestPhaseConsult(phaseInput, { fetch: f, env: { ...env, AI_HINT_MODEL: "h1" } });
    expect(r).toEqual({ ok: true, text: answer, rejected: [], model: "h1" });
    const msgs = JSON.parse(f.mock.calls[0][1].body).messages as { role: string; content: string }[];
    expect(msgs[0].content).toContain("代わりに書きません");
    expect(msgs[msgs.length - 1].content).toContain("<<<成果物ここから>>>\n# 企画\n<<<成果物ここまで>>>");
  });

  it("コードが多ければ、相談用の文で 1 回だけ作り直させる（ファイルは無いので、長いコードの行も弾く）", async () => {
    const f = vi.fn().mockResolvedValueOnce(res(codey)).mockResolvedValueOnce(res(answer));
    const r = await requestPhaseConsult(phaseInput, { fetch: f, env });
    expect(r).toMatchObject({ ok: true, text: answer, rejected: [codey] });
    const msgs = JSON.parse(f.mock.calls[1][1].body).messages as { role: string; content: string }[];
    expect(msgs[0].content).toContain("代わりに書きません");
    expect(msgs[msgs.length - 2]).toEqual({ role: "assistant", content: codey });
    expect(msgs[msgs.length - 1].content).toContain("コードは書きません");
  });

  it("2 回とも弾かれると code_only", async () => {
    const f = vi.fn().mockImplementation(async () => res(codey));
    const r = await requestPhaseConsult(phaseInput, { fetch: f, env });
    expect(r).toEqual({ ok: false, reason: "code_only", rejected: [codey, codey] });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("429 → rate_limited（作り直さない）", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 429 }));
    const r = await requestPhaseConsult(phaseInput, { fetch: f, env });
    expect(r).toMatchObject({ ok: false, reason: "rate_limited" });
    expect(f).toHaveBeenCalledTimes(1);
  });
});
