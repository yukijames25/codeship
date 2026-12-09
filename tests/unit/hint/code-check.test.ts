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

describe("codeCheck: レビュー 1 回目の回帰テスト", () => {
  describe("コードの言葉で始まる日本語の文は、コード行として数えない", () => {
    it.each([
      "document.querySelector で要素を取って、textContent に文字を入れてみましょう。次に確認してください。",
      "<button> タグの中に文字を入れて、クリックしたときの動きを addEventListener で調べてみましょう。",
      "console.log で変数の中身を表示して、どこで値が変わるのか確かめてみましょう。",
      "if 文の条件が本当に true になっているか、console.log で確かめてから次へ進んでみましょう。",
      "const と let の違いを、基礎期の「変数」の課題でもう一度見返してみると分かりやすいです。",
      "for文で配列を1つずつ取り出すところを、基礎期の配列の課題で見返してみましょう。ヒントになります。",
      "return の後ろに書いた行は動かないので、どこで関数が終わっているかを確かめてみましょう。",
    ])("%s", (prose) => {
      expect(codeCheck(prose, {})).toEqual({ ok: true });
    });

    it("日本語の文が 5 行以上続いても、行数の上限には数えない", () => {
      const text = Array.from({ length: 6 }, (_, i) => `console.log で ${i} 番目の値を見てみましょう。`).join(
        "\n",
      );
      expect(codeCheck(text, {})).toEqual({ ok: true });
    });

    it("日本語の前にある長いコードの部分は 40 文字の決まりで数える", () => {
      const text = 'document.getElementById("total").textContent = sum; と書けば表示されます。';
      expect(codeCheck(text, {})).toEqual({ ok: false, reason: "new_long_code_line" });
    });

    it("文字列の中の日本語は、日本語の文として扱わない", () => {
      const text = 'document.getElementById("msg").textContent = "保存しました";';
      expect(codeCheck(text, {})).toEqual({ ok: false, reason: "new_long_code_line" });
    });
  });

  describe("囲まれていないコードも数える", () => {
    it("4 文字下げの代入 10 行（; なし）は too_many_code_lines", () => {
      const text = Array.from({ length: 10 }, (_, i) => `    el${i}.textContent = value${i}`).join("\n");
      expect(codeCheck(`こう書きます。\n${text}`, {})).toEqual({
        ok: false,
        reason: "too_many_code_lines",
      });
    });

    it("~~~ で囲んだ 6 行は too_many_code_lines", () => {
      const text = ["~~~js", "a();", "b();", "c();", "d();", "e();", "f();", "~~~"].join("\n");
      expect(codeCheck(text, {})).toEqual({ ok: false, reason: "too_many_code_lines" });
    });

    it("~~~ で囲んだ 4 行は ok", () => {
      const text = ["~~~", "a();", "b();", "c();", "d();", "~~~"].join("\n");
      expect(codeCheck(text, {})).toEqual({ ok: true });
    });

    it("4 文字下げの 6 行は too_many_code_lines", () => {
      const text = ["    let a = 1", "    let b = 2", "    a = a + b", "    b = a", "    show(a)", "    show(b)"].join(
        "\n",
      );
      expect(codeCheck(text, {})).toEqual({ ok: false, reason: "too_many_code_lines" });
    });

    it("タブ下げの 5 行は too_many_code_lines", () => {
      const text = ["\ta = 1", "\tb = 2", "\tc = 3", "\td = 4", "\te = 5"].join("\n");
      expect(codeCheck(text, {})).toEqual({ ok: false, reason: "too_many_code_lines" });
    });

    it("囲まれていないコード行とコードブロックの行は合わせて数える", () => {
      const text = ["x = 1", "y = 2", "```", "a();", "b();", "c();", "```"].join("\n");
      expect(codeCheck(text, {})).toEqual({ ok: false, reason: "too_many_code_lines" });
    });

    it("; も先頭の言葉も無い長い代入行は new_long_code_line", () => {
      const text = 'el.textContent = document.getElementById("name").value';
      expect(text.length).toBeGreaterThanOrEqual(40);
      expect(codeCheck(text, {})).toEqual({ ok: false, reason: "new_long_code_line" });
    });

    it("日本語の箇条書きを下げても、コードとして数えない", () => {
      const text = ["手順です。", ...Array.from({ length: 6 }, (_, i) => `    - ${i + 1}. ボタンを押したときの動きを確かめます`)].join(
        "\n",
      );
      expect(codeCheck(text, {})).toEqual({ ok: true });
    });
  });

  describe("1 行の ``` は囲みを始めない", () => {
    it("```const a = 1``` と書きます。の後に文が 7 行続いても ok", () => {
      const prose = Array.from({ length: 7 }, (_, i) => `${i + 1} 行目の説明です。`);
      const text = ["```const a = 1``` と書きます。", ...prose].join("\n");
      expect(codeCheck(text, {})).toEqual({ ok: true });
    });

    it("1 行の ``` の中身はインラインコードとして 40 文字の決まりで数える", () => {
      expect(codeCheck(`\`\`\`${line40}\`\`\` と書きます。`, {})).toEqual({
        ok: false,
        reason: "new_long_code_line",
      });
    });
  });
});
