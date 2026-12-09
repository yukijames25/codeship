import { describe, expect, test } from "vitest";
import { PROJECT_FILE_MAX_CHARS, PROJECT_MAX_FILES, PROJECT_TOTAL_MAX_CHARS } from "@/config/limits";
import { contentTypeFor, isAllowedPath, resolveRelative, validateFiles } from "@/lib/project/files";

describe("isAllowedPath", () => {
  test.each([
    ["index.html", true],
    ["style.css", true],
    ["lib/crypto.js", true],
    ["my-app_2.min.js", true],
    ["a/b/c.js", false],
    ["../x.js", false],
    ["./x.js", false],
    ["/x.js", false],
    ["x.png", false],
    [".js", false],
    ["", false],
    ["lib/", false],
    ["lib//a.js", false],
    ["..\\x.js", false],
    ["a b.js", false],
    ["あ.js", false],
    ["x.JS", false],
    ["%2e%2e/x.js", false],
    ["../lib/x.js", false],
    ["lib/.x.js", false],
    ["a.js/b.js", false],
    ["index.html/x.js", false],
    ["index.html\n", false],
  ])("%j → %s", (path, ok) => {
    expect(isAllowedPath(path)).toBe(ok);
  });
});

describe("validateFiles", () => {
  test("index.html があれば通る", () => {
    const r = validateFiles({ "index.html": "<p>a</p>", "lib/a.js": "" });
    expect(r).toEqual({ ok: true, files: { "index.html": "<p>a</p>", "lib/a.js": "" } });
  });

  test.each([null, undefined, "x", 1, [], [["index.html", "a"]]])("オブジェクトでない %j は失敗", (v) => {
    const r = validateFiles(v);
    expect(r.ok).toBe(false);
  });

  test("index.html が無いと失敗", () => {
    const r = validateFiles({ "app.js": "" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("index.html");
  });

  test("許されないパスは、そのパスの名前つきで失敗", () => {
    const r = validateFiles({ "index.html": "", "a/b/c.js": "" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("a/b/c.js");
  });

  test("中身が文字列でないと失敗", () => {
    const r = validateFiles({ "index.html": 1 });
    expect(r.ok).toBe(false);
  });

  test("__proto__ のようなキーも、パスとして断る", () => {
    const r = validateFiles(JSON.parse('{"index.html":"","__proto__":"x"}'));
    expect(r.ok).toBe(false);
  });

  test("1ファイルの上限を超えると日本語のメッセージ", () => {
    const r = validateFiles({ "index.html": "a".repeat(PROJECT_FILE_MAX_CHARS + 1) });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.message).toContain("index.html");
      expect(r.message).toMatch(/文字/);
    }
    expect(validateFiles({ "index.html": "a".repeat(PROJECT_FILE_MAX_CHARS) }).ok).toBe(true);
  });

  test("ファイル数の上限を超えると失敗", () => {
    const files: Record<string, string> = { "index.html": "" };
    for (let i = 1; i < PROJECT_MAX_FILES; i++) files[`f${i}.js`] = "";
    expect(validateFiles(files).ok).toBe(true);
    files["extra.js"] = "";
    const r = validateFiles(files);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain(String(PROJECT_MAX_FILES));
  });

  test("合計の上限を超えると失敗", () => {
    const files: Record<string, string> = { "index.html": "" };
    const per = PROJECT_FILE_MAX_CHARS;
    for (let i = 0; i * per <= PROJECT_TOTAL_MAX_CHARS; i++) files[`f${i}.js`] = "a".repeat(per);
    const r = validateFiles(files);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/合計/);
  });

  test("返す files は元のオブジェクトと別", () => {
    const input = { "index.html": "x" };
    const r = validateFiles(input);
    expect(r.ok && r.files).not.toBe(input);
  });
});

describe("contentTypeFor", () => {
  test("拡張子ごとの Content-Type", () => {
    expect(contentTypeFor("index.html")).toBe("text/html; charset=utf-8");
    expect(contentTypeFor("style.css")).toBe("text/css; charset=utf-8");
    expect(contentTypeFor("lib/crypto.js")).toBe("text/javascript; charset=utf-8");
  });
});

describe("resolveRelative", () => {
  test.each<[string, string, string | null]>([
    ["lib/a.js", "./b.js", "lib/b.js"],
    ["lib/a.js", "../c.js", "c.js"],
    ["a.js", "../x.js", null],
    ["index.html", "style.css", "style.css"],
    ["index.html", "./lib/crypto.js", "lib/crypto.js"],
    ["index.html", "lib/crypto.js", "lib/crypto.js"],
    ["lib/a.js", "./../lib/./b.js", "lib/b.js"],
    ["lib/a.js", "../../x.js", null],
    ["index.html", "style.css?v=2", "style.css"],
    ["index.html", "style.css#top", "style.css"],
    ["index.html", "https://cdn.jsdelivr.net/npm/x.js", null],
    ["index.html", "//cdn.example.com/x.js", null],
    ["index.html", "/style.css", null],
    ["index.html", "data:text/css,a", null],
    ["index.html", "", null],
    ["index.html", "lib\\a.js", null],
    ["index.html", "./", null],
  ])("(%s, %s) → %s", (from, ref, want) => {
    expect(resolveRelative(from, ref)).toBe(want);
  });
});
