import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/chat", async (importOriginal) => {
  const m = await importOriginal<typeof import("@/lib/ai/chat")>();
  return { ...m, chatJson: vi.fn(m.chatJson) };
});

import { chatJson } from "@/lib/ai/chat";
import { reflectionModel, requestReflectionVerdicts } from "@/lib/grading/reflection-client";
import type { ReflectionPromptInput } from "@/lib/grading/reflection-prompt";
import { reviewConfig } from "@/lib/review/client";

const REFLECTION = "考察の文です。条件をよく読み、先に小さい方の条件を if 文で書きました。そのあとで大きい方を書きました。";
const CODE_JS = "const secretCodeLine = 42;";

const input: ReflectionPromptInput = {
  statement: "課題の文です。",
  reflectionPrompt: "どの条件を先に書きましたか。",
  criteria: [{ id: "reflection", condition: "考察が問いに答えていない", explain: "問いに答えましょう。" }],
  violatedConditions: [],
  writeTabs: ["js"],
  code: { html: "", css: "", js: CODE_JS },
  reflection: REFLECTION,
  examples: [],
  candidates: [{ id: "cand-1", explain: "候補の説明です。" }],
};

const env = { GROQ_API_KEY: "test-key", AI_REVIEW_MODEL: "test-model" };
const good = { criteria: [{ id: "reflection", fits: true, mistakeId: null, note: "問いに答えています。" }] };

function res(content: string, totalTokens?: number, status = 200, headers?: Record<string, string>) {
  const body: Record<string, unknown> = { choices: [{ message: { content } }] };
  if (totalTokens !== undefined) body.usage = { total_tokens: totalTokens };
  return new Response(JSON.stringify(body), { status, headers });
}
const rateLimited = (retryAfter: string) => new Response("{}", { status: 429, headers: { "retry-after": retryAfter } });

function bodyOf(f: ReturnType<typeof vi.fn>, i: number) {
  return JSON.parse((f.mock.calls[i][1] as RequestInit).body as string) as {
    model: string;
    temperature: number;
    messages: { role: string; content: string }[];
  };
}

describe("reflectionModel", () => {
  test("AI_GRADING_MODEL があればそれ、無ければ reviewConfig の model", () => {
    expect(reflectionModel({ AI_GRADING_MODEL: " grading-model " })).toBe("grading-model");
    expect(reflectionModel({ AI_GRADING_MODEL: "  ", AI_REVIEW_MODEL: "test-model" })).toBe("test-model");
    expect(reflectionModel({})).toBe(reviewConfig({}).model);
  });
});

describe("requestReflectionVerdicts", () => {
  test("キー無し → no_key、fetch を呼ばない", async () => {
    const f = vi.fn();
    const r = await requestReflectionVerdicts(input, { fetch: f as unknown as typeof fetch, env: { AI_REVIEW_MODEL: "test-model" } });
    expect(r).toEqual({ status: "unavailable", reason: "no_key", model: "test-model" });
    expect(f).not.toHaveBeenCalled();
  });

  test("AI_GRADING_MODEL があればそれで呼ぶ", async () => {
    const f = vi.fn().mockResolvedValue(res(JSON.stringify(good)));
    const r = await requestReflectionVerdicts(input, { fetch: f, env: { ...env, AI_GRADING_MODEL: "grading-model" } });
    expect(r).toMatchObject({ status: "ok", model: "grading-model" });
    expect(bodyOf(f, 0).model).toBe("grading-model");
  });

  test("正しい応答 → ok、temperature 0、1 回目の timeout は 15 秒まで", async () => {
    vi.mocked(chatJson).mockClear();
    const f = vi.fn().mockResolvedValue(res(JSON.stringify(good), 321));
    const r = await requestReflectionVerdicts(input, { fetch: f, env });
    expect(r).toEqual({
      status: "ok",
      model: "test-model",
      totalTokens: 321,
      verdicts: [{ criterionId: "reflection", fits: true, mistakeId: null, note: "問いに答えています。", noteReplaced: false }],
    });
    expect(f).toHaveBeenCalledTimes(1);
    const body = bodyOf(f, 0);
    expect(body.temperature).toBe(0);
    expect(body.model).toBe("test-model");
    expect(JSON.stringify(body.messages)).toContain(REFLECTION);
    expect(vi.mocked(chatJson).mock.calls[0][1]).toMatchObject({ timeoutMs: 15_000, temperature: 0, key: "test-key" });
  });

  test("候補にない mistakeId は null、候補の id はそのまま", async () => {
    const out = { criteria: [{ id: "reflection", fits: false, mistakeId: "cand-1", note: "問いを読みましょう。" }] };
    const r = await requestReflectionVerdicts(input, { fetch: vi.fn().mockResolvedValue(res(JSON.stringify(out))), env });
    expect(r).toMatchObject({ status: "ok", verdicts: [{ fits: false, mistakeId: "cand-1" }] });
    expect(r).not.toHaveProperty("totalTokens");
  });

  test("note が考察を書き写していれば決まった文にし、2 回目は呼ばない", async () => {
    const out = { criteria: [{ id: "reflection", fits: true, mistakeId: null, note: REFLECTION }] };
    const f = vi.fn().mockResolvedValue(res(JSON.stringify(out)));
    const r = await requestReflectionVerdicts(input, { fetch: f, env });
    expect(r).toMatchObject({ status: "ok", verdicts: [{ noteReplaced: true }] });
    expect(f).toHaveBeenCalledTimes(1);
  });

  test("note がコードを書き写していても決まった文にする", async () => {
    const long = "const secretCodeLine = 42; const secretCodeLine = 42;";
    const withCode = { ...input, code: { html: "", css: "", js: long } };
    const out = { criteria: [{ id: "reflection", fits: true, mistakeId: null, note: long }] };
    const r = await requestReflectionVerdicts(withCode, { fetch: vi.fn().mockResolvedValue(res(JSON.stringify(out))), env });
    expect(r).toMatchObject({ status: "ok", verdicts: [{ noteReplaced: true }] });
  });

  test("429 → rate_limited、retry-after で minute / day。2 回目を呼ばない", async () => {
    const f1 = vi.fn().mockResolvedValue(rateLimited("30"));
    expect(await requestReflectionVerdicts(input, { fetch: f1, env })).toEqual({
      status: "unavailable",
      reason: "rate_limited",
      scope: "minute",
      model: "test-model",
    });
    expect(f1).toHaveBeenCalledTimes(1);

    const f2 = vi.fn().mockResolvedValue(rateLimited("3600"));
    expect(await requestReflectionVerdicts(input, { fetch: f2, env })).toMatchObject({
      status: "unavailable",
      reason: "rate_limited",
      scope: "day",
    });
    expect(f2).toHaveBeenCalledTimes(1);
  });

  test("500 → error、2 回目を呼ばない", async () => {
    const f = vi.fn().mockResolvedValue(new Response("x", { status: 500 }));
    expect(await requestReflectionVerdicts(input, { fetch: f, env })).toEqual({
      status: "unavailable",
      reason: "error",
      model: "test-model",
    });
    expect(f).toHaveBeenCalledTimes(1);
  });

  test("時間切れ → timeout", async () => {
    const f = vi.fn().mockRejectedValue(Object.assign(new Error("t"), { name: "TimeoutError" }));
    expect(await requestReflectionVerdicts(input, { fetch: f, env })).toEqual({
      status: "unavailable",
      reason: "timeout",
      model: "test-model",
    });
    expect(f).toHaveBeenCalledTimes(1);
  });

  test("1 回目が形くずれ → 2 回目の body に考察・コードの文字列が無く、候補の id と 1 回目の出力がある", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(res("こわれた出力 fits=yes", 500))
      .mockResolvedValueOnce(res(JSON.stringify(good), 120));
    const r = await requestReflectionVerdicts(input, { fetch: f, env });
    expect(r).toMatchObject({ status: "ok", totalTokens: 620, model: "test-model" });
    expect(f).toHaveBeenCalledTimes(2);
    const second = bodyOf(f, 1);
    const text = JSON.stringify(second.messages);
    expect(text).not.toContain(REFLECTION);
    expect(text).not.toContain(CODE_JS);
    expect(text).not.toContain(input.statement);
    expect(text).toContain("cand-1");
    expect(text).toContain("こわれた出力 fits=yes");
    expect(second.temperature).toBe(0);
  });

  test("totalTokens は分かった分だけ足す", async () => {
    const f = vi.fn().mockResolvedValueOnce(res("broken")).mockResolvedValueOnce(res(JSON.stringify(good), 80));
    expect(await requestReflectionVerdicts(input, { fetch: f, env })).toMatchObject({ status: "ok", totalTokens: 80 });
  });

  test("2 回目も形くずれ → invalid", async () => {
    const f = vi.fn().mockImplementation(async () => res("broken"));
    expect(await requestReflectionVerdicts(input, { fetch: f, env })).toEqual({
      status: "unavailable",
      reason: "invalid",
      model: "test-model",
    });
    expect(f).toHaveBeenCalledTimes(2);
  });

  test("2 回目が 429 → rate_limited と scope", async () => {
    const f = vi.fn().mockResolvedValueOnce(res("broken")).mockResolvedValueOnce(rateLimited("3600"));
    expect(await requestReflectionVerdicts(input, { fetch: f, env })).toMatchObject({
      status: "unavailable",
      reason: "rate_limited",
      scope: "day",
    });
  });

  test("残り 3 秒未満なら 2 回目を呼ばず timeout", async () => {
    let t = 0;
    const f = vi.fn().mockImplementation(async () => {
      t += 17_500; // 1 回目で 17.5 秒使い、残り 2.5 秒
      return res("broken");
    });
    const r = await requestReflectionVerdicts(input, { fetch: f, env, now: () => t, budgetMs: 20_000 });
    expect(r).toEqual({ status: "unavailable", reason: "timeout", model: "test-model" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  test("残りが 3 秒以上なら 2 回目を呼び、その timeout は残りまで", async () => {
    let t = 0;
    vi.mocked(chatJson).mockClear();
    const f = vi.fn().mockImplementation(async () => {
      if (f.mock.calls.length === 1) {
        t += 16_000;
        return res("broken");
      }
      return res(JSON.stringify(good));
    });
    const r = await requestReflectionVerdicts(input, { fetch: f, env, now: () => t, budgetMs: 20_000 });
    expect(r).toMatchObject({ status: "ok" });
    expect(f).toHaveBeenCalledTimes(2);
    const timeouts = vi.mocked(chatJson).mock.calls.map((c) => c[1].timeoutMs);
    expect(timeouts).toEqual([15_000, 4_000]);
  });

  test("持ち時間が無ければ呼ばずに timeout", async () => {
    const f = vi.fn();
    const r = await requestReflectionVerdicts(input, { fetch: f as unknown as typeof fetch, env, budgetMs: 0 });
    expect(r).toMatchObject({ status: "unavailable", reason: "timeout" });
    expect(f).not.toHaveBeenCalled();
  });

  test("criteria が無ければ invalid（呼ばない）", async () => {
    const f = vi.fn();
    const r = await requestReflectionVerdicts({ ...input, criteria: [] }, { fetch: f as unknown as typeof fetch, env });
    expect(r).toMatchObject({ status: "unavailable", reason: "invalid" });
    expect(f).not.toHaveBeenCalled();
  });
});
