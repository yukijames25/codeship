import { describe, expect, test } from "vitest";
import { isTryLang, parseTryBlock } from "@/lib/content/try-block";

describe("parseTryBlock", () => {
  test("try は --- html / css / js の区切りで分ける", () => {
    expect(parseTryBlock("try", "--- html\n<p>a</p>\n--- js\nconsole.log(1)")).toEqual({
      html: "<p>a</p>",
      css: "",
      js: "console.log(1)",
    });
  });

  test("最初の区切りより前に文字があればエラー", () => {
    expect(() => parseTryBlock("try", "hello\n--- html\n<p>a</p>")).toThrow(/区切り/);
  });

  test("同じ区切りが2回あればエラー", () => {
    expect(() => parseTryBlock("try", "--- js\na\n--- js\nb")).toThrow();
  });

  test("try-css は css だけに入る", () => {
    expect(parseTryBlock("try-css", "p{color:red}")).toEqual({ html: "", css: "p{color:red}", js: "" });
  });

  test("try-html と try-js", () => {
    expect(parseTryBlock("try-html", "<p>a</p>").html).toBe("<p>a</p>");
    expect(parseTryBlock("try-js", "let a = 1").js).toBe("let a = 1");
  });

  test("isTryLang", () => {
    expect(isTryLang("try-js")).toBe(true);
    expect(isTryLang("js")).toBe(false);
    expect(isTryLang(undefined)).toBe(false);
  });
});
