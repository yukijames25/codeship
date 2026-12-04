import { describe, expect, test } from "vitest";
import { stripComments } from "@/lib/grading/strip-comments";

describe("stripComments", () => {
  test("html のコメントは空白1つに置きかえる", () => {
    expect(stripComments("a<!-- </h1> -->b", "html")).toBe("a b");
  });
  test("閉じていない <!-- は最後まで消す", () => {
    expect(stripComments("a<h1>x</h1><!-- x", "html")).toBe("a<h1>x</h1> ");
  });
  test("コメントの無い文はそのまま", () => {
    expect(stripComments("<h1>a</h1>\n<p>b</p>", "html")).toBe("<h1>a</h1>\n<p>b</p>");
  });
  test("css のコメントは空白1つに置きかえる", () => {
    expect(stripComments("a/* padding: 1px */b", "css")).toBe("a b");
    expect(stripComments("/* a */ h1 {} /* b */", "css")).toBe("  h1 {}  ");
  });
  test("css の閉じていない /* は最後まで消す", () => {
    expect(stripComments("h1 { color: red; } /* p { padding: 1px; }", "css")).toBe("h1 { color: red; }  ");
  });
  test("js の // コメントは空白1つに置きかえ、文字列の中の // は残す", () => {
    expect(stripComments('let u = "https://x"; // console.log', "js")).toBe('let u = "https://x";  ');
  });
  test("js の /* */ コメントは空白1つに置きかえる", () => {
    expect(stripComments("/* a */b", "js")).toBe(" b");
    expect(stripComments("// a\n/* b */ x", "js")).toBe(" \n  x");
  });
  test("js の <!-- はブラウザと同じく行コメントとして消し、文字列の中の <!-- は残す", () => {
    expect(stripComments("// a\n/* b */ x <!-- c -->", "js")).toBe(" \n  x  ");
    expect(stripComments('let s = "<!-- a -->";', "js")).toBe('let s = "<!-- a -->";');
  });
  test("js が字句として読めないときはそのまま返す", () => {
    expect(stripComments("let a = 1；// x", "js")).toBe("let a = 1；// x");
  });
});
