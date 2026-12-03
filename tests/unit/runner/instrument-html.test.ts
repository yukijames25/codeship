import { describe, expect, test } from "vitest";
import { instrumentHtml } from "@/lib/runner/instrument-html";

const G = "__codeshipLoopGuard";

describe("instrumentHtml", () => {
  test("インラインの <script> のループにガードが入る（番号は firstId から）", () => {
    const r = instrumentHtml("<p>a</p><script>while(true){}</script>", 5);
    expect(r.html).toBe(`<p>a</p><script>while(true){${G}(5);}</script>`);
    expect(r.loops).toBe(1);
  });

  test("複数の <script> は続き番号", () => {
    const r = instrumentHtml("<script>for(;;){}</script><div></div><script>while(a){ while(b){} }</script>", 2);
    expect(r.html).toBe(
      `<script>for(;;){${G}(2);}</script><div></div><script>while(a){${G}(3); while(b){${G}(4);} }</script>`,
    );
    expect(r.loops).toBe(3);
  });

  test("大文字のタグや属性付きの閉じタグでも入る", () => {
    const r = instrumentHtml("<SCRIPT>while(1){}</SCRIPT >", 0);
    expect(r.html).toBe(`<SCRIPT>while(1){${G}(0);}</SCRIPT >`);
  });

  test("JS の type には入り、JS でない type と src 付きには入らない", () => {
    expect(instrumentHtml('<script type="text/javascript">while(1){}</script>', 0).loops).toBe(1);
    expect(instrumentHtml('<script type="module">while(1){}</script>', 0).loops).toBe(1);
    const plain = '<script type="text/plain">while(1){}</script>';
    expect(instrumentHtml(plain, 0)).toEqual({ html: plain, loops: 0 });
    const src = '<script src="a.js">while(1){}</script>';
    expect(instrumentHtml(src, 0)).toEqual({ html: src, loops: 0 });
  });

  test("構文エラーの <script> はそのまま", () => {
    const html = "<script>for(</script>";
    expect(instrumentHtml(html, 0)).toEqual({ html, loops: 0 });
  });

  test("コメント・textarea・ただの文字の中のループは触らない", () => {
    for (const html of [
      "<!-- <script>for(;;){}</script> -->",
      "<textarea><script>for(;;){}</script></textarea>",
      "<p>for(;;){}</p>",
      "<style>/* <script>for(;;){}</script> */</style>",
    ]) {
      expect(instrumentHtml(html, 0)).toEqual({ html, loops: 0 });
    }
  });

  test("on* 属性のループにも入る", () => {
    const r = instrumentHtml('<button onclick="while(true){}">押す</button>', 1);
    expect(r.html).toBe(`<button onclick="while(true){${G}(1);}">押す</button>`);
    expect(r.loops).toBe(1);
  });

  test("on* 属性で return が使える", () => {
    const r = instrumentHtml('<a href="#" onclick="for(;;){ return false }">x</a>', 0);
    expect(r.html).toBe(`<a href="#" onclick="for(;;){${G}(0); return false }">x</a>`);
  });

  test("引用符なし・単引用符の属性は二重引用符で書き直し、\" と & を文字参照にする", () => {
    expect(instrumentHtml("<b onclick=while(x);>y</b>", 0).html).toBe(
      `<b onclick="while(x){ ${G}(0); ; }">y</b>`,
    );
    expect(instrumentHtml(`<b onclick='while(x){ alert("a & b") }'>y</b>`, 0).html).toBe(
      `<b onclick="while(x){${G}(0); alert(&quot;a &amp; b&quot;) }">y</b>`,
    );
  });

  test("属性の文字参照を読んでからガードを入れる", () => {
    expect(instrumentHtml('<b onclick="while(x){ s = &quot;&lt;&#39;&#x41;&amp;&quot; }">y</b>', 0).html).toBe(
      `<b onclick="while(x){${G}(0); s = &quot;<'A&amp;&quot; }">y</b>`,
    );
  });

  test("知らない文字参照がある属性やループの無い属性はそのまま", () => {
    for (const html of [
      '<b onclick="while(x){ s = &nbsp; }">y</b>',
      "<b onclick='alert(1)'>y</b>",
      '<b title="for(;;){}">y</b>',
    ]) {
      expect(instrumentHtml(html, 0)).toEqual({ html, loops: 0 });
    }
  });

  test("属性値に > があってもタグを正しく読む", () => {
    const r = instrumentHtml('<div title="a>b" onclick="for(;;){}">c</div><script>while(1){}</script>', 0);
    expect(r.html).toBe(`<div title="a>b" onclick="for(;;){${G}(0);}">c</div><script>while(1){${G}(1);}</script>`);
  });

  test("閉じられていない <script> は最後まで", () => {
    const r = instrumentHtml("<script>while(1){}", 0);
    expect(r.html).toBe(`<script>while(1){${G}(0);}`);
  });
  test("C1 制御文字域（0x80〜0x9F）・0・サロゲート・範囲外の数値参照がある属性はそのまま", () => {
    for (const ref of ["&#128;", "&#x9F;", "&#0;", "&#xD800;", "&#x110000;"]) {
      const html = `<b onclick="while(x){ s = '${ref}' }">y</b>`;
      expect(instrumentHtml(html, 0)).toEqual({ html, loops: 0 });
    }
  });
});
