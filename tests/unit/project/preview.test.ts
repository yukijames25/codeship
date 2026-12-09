import { describe, expect, test } from "vitest";
import { buildPreviewHtml } from "@/lib/project/preview";

function importMap(html: string): { imports: Record<string, string> } {
  const m = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error("import map が無い");
  return JSON.parse(m[1]);
}

function decodeDataUrl(url: string): string {
  const prefix = "data:text/javascript;base64,";
  expect(url.startsWith(prefix)).toBe(true);
  return Buffer.from(url.slice(prefix.length), "base64").toString("utf8");
}

/** 開始タグと終了タグの数 */
function countTags(html: string, name: string) {
  const open = html.match(new RegExp(`<${name}[\\s>]`, "gi"))?.length ?? 0;
  const close = html.match(new RegExp(`</${name}[\\s>]`, "gi"))?.length ?? 0;
  return { open, close };
}

describe("buildPreviewHtml", () => {
  test("<link rel=stylesheet href=style.css> が <style> になる", () => {
    const r = buildPreviewHtml({
      "index.html": '<head><link rel="stylesheet" href="style.css"></head><p>a</p>',
      "style.css": "p { color: red; }",
    });
    expect(r.missing).toEqual([]);
    expect(r.html).toBe("<head><style>p { color: red; }</style></head><p>a</p>");
  });

  test("フォルダの中の CSS と、media 属性", () => {
    const r = buildPreviewHtml({
      "index.html": "<link href='css/a.css' rel=stylesheet media=\"print\">",
      "css/a.css": "a{}",
    });
    expect(r.html).toBe('<style media="print">a{}</style>');
  });

  test("classic の <script src> が中身に置きかわる", () => {
    const r = buildPreviewHtml({
      "index.html": '<body><script src="app.js"></script></body>',
      "app.js": 'console.log("hi");',
    });
    expect(r.missing).toEqual([]);
    expect(r.html).toBe('<body><script>console.log("hi");</script></body>');
  });

  test("中身の </script> や </style> で要素が閉じない", () => {
    const r = buildPreviewHtml({
      "index.html": '<link rel="stylesheet" href="a.css"><script src="app.js"></script><p>end</p>',
      "a.css": 'p::after { content: "</style><b>x</b>"; }',
      "app.js": 'const s = "</script><b>x</b>"; const t = "</SCRIPT >"; const c = "<!--<script>";',
    });
    // 中身の "<script>" は文字列のまま（`<!--` が無ければ script data escaped 状態に入らない）
    expect(r.html.match(/<\/script/gi)).toHaveLength(1);
    expect(r.html).not.toContain("<!--");
    expect(countTags(r.html, "style")).toEqual({ open: 1, close: 1 });
    expect(r.html.endsWith("</script><p>end</p>")).toBe(true);
  });

  test("type=module の HTML に import map が入り、./lib/crypto.js のキーが data URL", () => {
    const r = buildPreviewHtml({
      "index.html":
        '<script type="module">import { hello } from "./lib/crypto.js";\nconsole.log(hello());</script>',
      "lib/crypto.js": 'export function hello() { return "やあ"; }',
    });
    expect(r.missing).toEqual([]);
    const map = importMap(r.html);
    expect(decodeDataUrl(map.imports["./lib/crypto.js"])).toContain('return "やあ"');
    // import map は学習者のモジュールより前にある
    expect(r.html.indexOf('type="importmap"')).toBeLessThan(r.html.indexOf('type="module"'));
  });

  test("モジュールの中の相対 import / export from はルートからのパスに書きかえ、map で解決できる", () => {
    const r = buildPreviewHtml({
      "index.html": '<script type="module" src="lib/store.js"></script>',
      "lib/store.js":
        'import { a } from "./crypto.js";\nimport "../side.js";\nexport { b } from "./b.js";\nexport * from "./c.js";\nexport const x = a;',
      "lib/crypto.js": "export const a = 1;",
      "lib/b.js": "export const b = 2;",
      "lib/c.js": "export const c = 3;",
      "side.js": "",
    });
    expect(r.missing).toEqual([]);
    const map = importMap(r.html);
    const store = decodeDataUrl(map.imports["./lib/store.js"]);
    const specifiers = [...store.matchAll(/(?:from|import)\s*"([^"]+)"/g)].map((m) => m[1]);
    expect(specifiers).toHaveLength(4);
    // 書きかえた指定子は、どれも map のキーで、指す先が正しいファイル
    expect(decodeDataUrl(map.imports[specifiers[0]])).toBe("export const a = 1;");
    expect(decodeDataUrl(map.imports[specifiers[1]])).toBe("");
    expect(decodeDataUrl(map.imports[specifiers[2]])).toBe("export const b = 2;");
    expect(decodeDataUrl(map.imports[specifiers[3]])).toBe("export const c = 3;");
    // src のモジュールは、map と同じ data URL で読む（同じモジュールとして1回だけ動く）
    expect(r.html).toContain(`<script type="module" src="${map.imports["./lib/store.js"]}"></script>`);
  });

  test("インラインのモジュールの相対 import（動的 import も）を書きかえる", () => {
    const r = buildPreviewHtml({
      "index.html": '<script type="module">import { a } from "./lib/a.js"; import("./lib/a.js");</script>',
      "lib/a.js": "export const a = 1;",
    });
    const map = importMap(r.html);
    const inline = /<script type="module">([\s\S]*?)<\/script>/.exec(r.html)![1];
    const specs = [...inline.matchAll(/(?:from\s*|import\()"([^"]+)"/g)].map((m) => m[1]);
    expect(specs).toHaveLength(2);
    for (const s of specs) expect(decodeDataUrl(map.imports[s])).toBe("export const a = 1;");
  });

  test("無い href / src / import が missing に入る", () => {
    const r = buildPreviewHtml({
      "index.html":
        '<link rel="stylesheet" href="nope.css"><script src="gone.js"></script><script type="module" src="main.js"></script>',
      "main.js": 'import { x } from "./lib/none.js";',
    });
    expect(r.missing).toEqual(["nope.css", "gone.js", "lib/none.js"]);
  });

  test("プロジェクトの外を指す参照も missing に入る", () => {
    const r = buildPreviewHtml({
      "index.html": '<script src="../secret.js"></script><link rel="stylesheet" href="/x.css">',
    });
    expect(r.missing).toEqual(["../secret.js", "/x.css"]);
    // 外へは読みに行かせず、iframe の中で分かるエラーにする
    expect(r.html).not.toContain("secret.js\"></script>");
    expect(r.html).not.toContain("<link");
    expect(r.html).toBe('<script>console.error("見つからないファイルがあります: ../secret.js, /x.css");</script>');
  });

  test("インラインのモジュールの、無い・外を指す相対 import は、親のオリジンに読みに行かない指定子に書きかえる", () => {
    const r = buildPreviewHtml({
      "index.html":
        '<script type="module">import "./lib/none.js"; import "/x.js"; import "../outside.js"; import("./gone.js"); import "https://cdn.jsdelivr.net/npm/a@1/+esm";</script>',
    });
    expect(r.missing).toEqual(["lib/none.js", "/x.js", "../outside.js", "gone.js"]);
    const inline = /<script type="module">([\s\S]*?)<\/script>/.exec(r.html)![1];
    const specs = [...inline.matchAll(/(?:import\s*|import\()"([^"]+)"/g)].map((m) => m[1]);
    expect(specs).toHaveLength(5);
    // CDN はそのまま。ほかは相対でも絶対パスでもなく（URL として解決されない裸の指定子）、map にも無い
    expect(specs[4]).toBe("https://cdn.jsdelivr.net/npm/a@1/+esm");
    const map = importMap(r.html);
    for (const s of specs.slice(0, 4)) {
      expect(s).not.toMatch(/^(\.{0,2}\/|[A-Za-z][A-Za-z0-9+.-]*:)/);
      expect(map.imports[s]).toBeUndefined();
    }
    expect(specs[0]).toContain("lib/none.js");
  });

  test("モジュールのファイルの中の、無い相対 import も書きかえる", () => {
    const r = buildPreviewHtml({
      "index.html": '<script type="module" src="app.js"></script>',
      "app.js": 'import "./none.js";\nexport * from "../up.js";',
    });
    expect(r.missing).toEqual(["none.js", "../up.js"]);
    const app = decodeDataUrl(importMap(r.html).imports["./app.js"]);
    expect(app).not.toContain('"./none.js"');
    expect(app).not.toContain('"../up.js"');
  });

  test("href / src の前後の空白は、ブラウザと同じく無視する", () => {
    const r = buildPreviewHtml({
      "index.html": '<link rel="stylesheet" href=" a.css "><script src="\napp.js "></script>',
      "a.css": "a{}",
      "app.js": "x",
    });
    expect(r.missing).toEqual([]);
    expect(r.html).toBe("<style>a{}</style><script>x</script>");
  });

  test("nomodule の classic script は、モジュールに対応したブラウザと同じく動かさない", () => {
    const r = buildPreviewHtml({
      "index.html": '<script nomodule src="old.js"></script><p>a</p>',
      "old.js": "x",
    });
    expect(r.html).toBe("<p>a</p>");
    expect(r.missing).toEqual([]);
  });

  test("http(s) の URL（CDN）はそのまま残す", () => {
    const html =
      '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/water.css@2/out/water.css">' +
      '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>';
    const r = buildPreviewHtml({ "index.html": html });
    expect(r.html).toBe(html);
    expect(r.missing).toEqual([]);
  });

  test("モジュールの中の CDN の import はそのまま", () => {
    const r = buildPreviewHtml({
      "index.html": '<script type="module" src="app.js"></script>',
      "app.js": 'import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";',
    });
    const map = importMap(r.html);
    expect(decodeDataUrl(map.imports["./app.js"])).toContain(
      '"https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm"',
    );
    expect(r.missing).toEqual([]);
  });

  test("コメントや <textarea> の中のタグは置きかえない", () => {
    const html = '<!-- <script src="app.js"></script> --><textarea><link rel="stylesheet" href="a.css"></textarea>';
    const r = buildPreviewHtml({ "index.html": html, "app.js": "x", "a.css": "y" });
    expect(r.html).toBe(html);
  });

  test("モジュールが無ければ import map を入れない", () => {
    const r = buildPreviewHtml({ "index.html": "<p>a</p>", "app.js": "" });
    expect(r.html).toBe("<p>a</p>");
  });

  test("defer の classic script は、読み込みの後に動くよう data URL の src にする", () => {
    const r = buildPreviewHtml({
      "index.html": '<head><script src="app.js" defer></script></head><body><p id="x"></p></body>',
      "app.js": 'document.getElementById("x").textContent = "ok";',
    });
    const m = /<script defer src="(data:[^"]+)"><\/script>/.exec(r.html);
    expect(m).not.toBeNull();
    expect(decodeDataUrl(m![1])).toContain('textContent = "ok"');
  });

  test("モジュールのループにもガードを入れる", () => {
    const r = buildPreviewHtml({
      "index.html": '<script type="module" src="app.js"></script>',
      "app.js": 'import "./b.js";\nwhile (true) {}',
      "b.js": "",
    });
    const map = importMap(r.html);
    expect(decodeDataUrl(map.imports["./app.js"])).toMatch(/while \(true\) \{__codeshipLoopGuard\(\d+\);\}/);
  });

  test("構文エラーのモジュールは、そのまま入れる（ブラウザのエラーを見せる）", () => {
    const r = buildPreviewHtml({
      "index.html": '<script type="module" src="app.js"></script>',
      "app.js": "import { from ;",
    });
    const map = importMap(r.html);
    expect(decodeDataUrl(map.imports["./app.js"])).toBe("import { from ;");
  });

  test("index.html が無ければ missing に入る", () => {
    const r = buildPreviewHtml({});
    expect(r.missing).toEqual(["index.html"]);
  });
});
