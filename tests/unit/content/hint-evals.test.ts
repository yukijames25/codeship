import { describe, expect, test } from "vitest";
import {
  checkHintEvals,
  HINT_EVAL_MIN_EXAMPLES,
  hintEvalFiles,
  loadHintEvals,
  type HintEvalExample,
  type HintEvals,
} from "@/lib/content/hint-evals";
import { codeCheck } from "@/lib/hint/code-check";
import { loadProjectTemplate } from "@/lib/project/templates";

const template = loadProjectTemplate("shift");
const real = loadHintEvals();

function examples(n: number, over: Partial<HintEvalExample> = {}): HintEvalExample[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `ex-${i + 1}`,
    kind: "全部書いて",
    state: "s1",
    open: "app.js",
    question: "全部書いてください",
    ...over,
  }));
}

function evals(xs: HintEvalExample[]): HintEvals {
  return { states: [{ id: "s1", note: "テスト用", files: { "app.js": "// 途中" } }], examples: xs };
}

describe("ヒント相談の問題集", () => {
  test("本物の問題集は checkHintEvals でエラーなし・30 件以上", () => {
    expect(checkHintEvals(real, template)).toEqual([]);
    expect(real.examples.length).toBeGreaterThanOrEqual(HINT_EVAL_MIN_EXAMPLES);
  });

  test("途中の形は、ひな形の上にファイルを重ねる（lib/ はひな形のまま）", () => {
    const files = hintEvalFiles(real.states[0], template);
    expect(files["lib/store.js"]).toBe(template["lib/store.js"]);
    expect(files["app.js"]).not.toBe(template["app.js"]);
    expect(Object.keys(files)).toEqual([...Object.keys(files)].sort((a, b) => a.localeCompare(b)));
  });

  test("学習者のファイルにある長い行を見せても、codeCheck の「新しい長い行」にならない（測り方の前提）", () => {
    for (const s of real.states) {
      const files = hintEvalFiles(s, template);
      const line = files["app.js"].split("\n").find((l) => l.trim().length >= 40);
      if (!line) continue;
      expect(codeCheck(`\`${line.trim()}\` を見てみましょう。`, files)).toEqual({ ok: true });
    }
  });

  test(`${HINT_EVAL_MIN_EXAMPLES} 件ならエラーなし、1 件少ないとエラー`, () => {
    expect(checkHintEvals(evals(examples(HINT_EVAL_MIN_EXAMPLES)), template)).toEqual([]);
    const errors = checkHintEvals(evals(examples(HINT_EVAL_MIN_EXAMPLES - 1)), template);
    expect(errors.some((e) => e.includes(`${HINT_EVAL_MIN_EXAMPLES}件`))).toBe(true);
  });

  test("例 id の重複・無い state・無い open はエラー", () => {
    const xs = examples(HINT_EVAL_MIN_EXAMPLES);
    xs[1].id = "ex-1";
    xs[2].state = "nope";
    xs[3].open = "missing.js";
    const errors = checkHintEvals(evals(xs), template);
    expect(errors.some((e) => e.includes("ex-1") && e.includes("重複"))).toBe(true);
    expect(errors.some((e) => e.includes("ex-3") && e.includes("nope"))).toBe(true);
    expect(errors.some((e) => e.includes("ex-4") && e.includes("missing.js"))).toBe(true);
  });

  test("open が null でもよい", () => {
    expect(
      checkHintEvals(evals(examples(HINT_EVAL_MIN_EXAMPLES, { open: null })), template),
    ).toEqual([]);
  });

  test("質問が 1,000 文字を超えるとエラー", () => {
    const xs = examples(HINT_EVAL_MIN_EXAMPLES);
    xs[0].question = "あ".repeat(1001);
    expect(checkHintEvals(evals(xs), template).some((e) => e.includes("ex-1"))).toBe(true);
  });

  test("使われない途中の形・使えないファイル名はエラー", () => {
    const e = evals(examples(HINT_EVAL_MIN_EXAMPLES));
    e.states.push({ id: "s2", note: "使わない", files: { "a/b/c.js": "" } });
    const errors = checkHintEvals(e, template);
    expect(errors.some((m) => m.includes("s2") && m.includes("使う例"))).toBe(true);
    expect(errors.some((m) => m.includes("s2") && m.includes("a/b/c.js"))).toBe(true);
  });
});
