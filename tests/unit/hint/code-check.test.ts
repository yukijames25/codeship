import { describe, expect, it } from "vitest";
import { codeCheck } from "@/lib/hint/code-check";

const fence = (lines: string[]) => ["```js", ...lines, "```"].join("\n");
const short = (i: number) => `x${i}++;`;
const line40 = "const answerValue = computeTotal(a, b);;"; // 40 文字
const line39 = line40.slice(0, 39);

describe("codeCheck", () => {
  it("長さを確かめる（テストの前提）", () => {
    expect(line40.length).toBe(40);
    expect(line39.length).toBe(39);
  });

  it("コードが無いヒントは ok", () => {
    expect(codeCheck("「addEventListener」で調べてみましょう。", {})).toEqual({ ok: true });
  });

  it("コードブロックの合計 4 行は ok", () => {
    const text = `考え方です。\n${fence([short(1), short(2)])}\nもう一つ。\n${fence([short(3), short(4)])}`;
    expect(codeCheck(text, {})).toEqual({ ok: true });
  });

  it("コードブロックの合計 5 行は too_many_code_lines", () => {
    const text = `${fence([short(1), short(2), short(3)])}\nと\n${fence([short(4), short(5)])}`;
    expect(codeCheck(text, {})).toEqual({ ok: false, reason: "too_many_code_lines" });
  });

  it("閉じていないコードブロックも最後まで数える", () => {
    const text = ["```", short(1), short(2), short(3), short(4), short(5)].join("\n");
    expect(codeCheck(text, {})).toEqual({ ok: false, reason: "too_many_code_lines" });
  });

  it("学習者のファイルにある 40 文字の行は ok", () => {
    const files = { "main.js": `let a = 1;\n    ${line40}\nlet b = 2;` };
    expect(codeCheck(fence([line40]), files)).toEqual({ ok: true });
  });

  it("学習者のファイルに無い 40 文字の行は new_long_code_line", () => {
    const files = { "main.js": "let a = 1;" };
    expect(codeCheck(fence([line40]), files)).toEqual({ ok: false, reason: "new_long_code_line" });
  });

  it("39 文字の行は ok", () => {
    expect(codeCheck(fence([line39]), {})).toEqual({ ok: true });
  });

  it("インラインコードの 40 文字も新しいコードとして数える", () => {
    expect(codeCheck(`ここは \`${line40}\` と書きます。`, {})).toEqual({
      ok: false,
      reason: "new_long_code_line",
    });
  });

  it("囲まれていなくてもコードらしい 40 文字の行は数える", () => {
    expect(codeCheck(`次のように書きます。\n${line40}`, {})).toEqual({
      ok: false,
      reason: "new_long_code_line",
    });
  });

  it("40 文字以上でも普通の文は数えない", () => {
    const prose =
      "エラー文の最初の行を読むと、どのファイルの何行目で止まったかが分かります。まずそこを開いてみましょう。";
    expect(prose.length).toBeGreaterThanOrEqual(40);
    expect(codeCheck(prose, {})).toEqual({ ok: true });
  });
});
