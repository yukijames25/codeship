import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InlineCodeText } from "@/app/_components/inline-code-text";
import { splitInlineCode } from "@/lib/inline-code";

describe("splitInlineCode", () => {
  it("バッククォートで囲まれた部分をコードとして切り出す", () => {
    expect(splitInlineCode("見出しの終了タグ `</h1>` がない")).toEqual([
      { text: "見出しの終了タグ ", code: false },
      { text: "</h1>", code: true },
      { text: " がない", code: false },
    ]);
  });

  it("文の先頭と末尾のコード、複数のコードを分ける", () => {
    expect(splitInlineCode("`<h1>` と `<p>`")).toEqual([
      { text: "<h1>", code: true },
      { text: " と ", code: false },
      { text: "<p>", code: true },
    ]);
  });

  it("対になっていないバッククォートは文字のまま残す", () => {
    expect(splitInlineCode("`a` と ` だけ")).toEqual([
      { text: "a", code: true },
      { text: " と ` だけ", code: false },
    ]);
    expect(splitInlineCode("閉じない `code")).toEqual([{ text: "閉じない `code", code: false }]);
  });

  it("中身が空の `` や、改行をまたぐ組はコードにしない", () => {
    expect(splitInlineCode("空の `` です")).toEqual([{ text: "空の `` です", code: false }]);
    expect(splitInlineCode("`a\nb`")).toEqual([{ text: "`a\nb`", code: false }]);
  });

  it("バッククォートが無ければ、そのまま1つの文字列", () => {
    expect(splitInlineCode("段落（p）が書かれていない")).toEqual([
      { text: "段落（p）が書かれていない", code: false },
    ]);
    expect(splitInlineCode("")).toEqual([]);
  });

  it("バッククォート以外の文字は1文字も変えない", () => {
    const s = "`let total = 計算の式;` のように変数に入れ、`console.log(total);` で表示 ` 残り";
    const joined = splitInlineCode(s)
      .map((p) => (p.code ? `\`${p.text}\`` : p.text))
      .join("");
    expect(joined).toBe(s);
  });
});

describe("InlineCodeText", () => {
  it("コードを <code> にし、< や & は HTML ではなく文字として出す", () => {
    const html = renderToStaticMarkup(<InlineCodeText text={"終了タグ `</h1>` と `a && b` がない"} />);
    expect(html).toBe(
      '終了タグ <code class="code-inline">&lt;/h1&gt;</code> と <code class="code-inline">a &amp;&amp; b</code> がない',
    );
  });

  it("タグのような文字列もコードの外では文字のまま（要素にならない）", () => {
    const html = renderToStaticMarkup(<InlineCodeText text={"<script>x</script> と `<b>`"} />);
    expect(html).toBe('&lt;script&gt;x&lt;/script&gt; と <code class="code-inline">&lt;b&gt;</code>');
  });

  it("対になっていないバッククォートはそのまま表示する", () => {
    expect(renderToStaticMarkup(<InlineCodeText text={"` だけ"} />)).toBe("` だけ");
  });
});
