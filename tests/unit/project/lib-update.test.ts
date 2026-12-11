import { describe, expect, test } from "vitest";
import { libUpdateNeeded, withTemplateLib } from "@/lib/project/lib-update";
import { loadProjectTemplate } from "@/lib/project/templates";

/** 新しいひな形（lib/rules.js がある） */
const TEMPLATE = {
  "index.html": "<main></main>",
  "app.js": "// ひな形の app.js",
  "style.css": "/* ひな形 */",
  "config.js": "export const MODE = 'local';",
  "lib/store.js": "export function addShift() {} // 新しい",
  "lib/rules.js": "export const REASONS = {};",
  "lib/crypto.js": "export function encryptName() {}",
};

/** 始めている学習者のプロジェクト（古い lib/store.js、lib/rules.js なし、自分で足した lib/mine.js） */
const OLD = {
  "index.html": "<main>わたしの画面</main>",
  "app.js": "import { addShift } from './lib/store.js';\n// 書きかけ",
  "style.css": "main { color: red; }",
  "config.js": "export const MODE = 'supabase';",
  "lib/store.js": "export function addShift() {} // 古い",
  "lib/crypto.js": "export function encryptName() {}",
  "lib/mine.js": "export const mine = 1;",
};

describe("libUpdateNeeded", () => {
  test("ひな形の lib/ が無い・ちがうなら true", () => {
    expect(libUpdateNeeded(OLD, TEMPLATE)).toBe(true);
    // store.js だけ新しくても、rules.js が無ければ true
    expect(libUpdateNeeded({ ...OLD, "lib/store.js": TEMPLATE["lib/store.js"] }, TEMPLATE)).toBe(true);
  });

  test("lib/ がひな形と同じなら false（lib/ の外のちがいと、自分で足した lib/ のファイルは見ない）", () => {
    expect(libUpdateNeeded(TEMPLATE, TEMPLATE)).toBe(false);
    expect(libUpdateNeeded(withTemplateLib(OLD, TEMPLATE), TEMPLATE)).toBe(false);
  });
});

describe("withTemplateLib", () => {
  test("lib/ のひな形のファイルだけを入れかえ、ほかは1字も変えない", () => {
    const next = withTemplateLib(OLD, TEMPLATE);
    expect(next["lib/store.js"]).toBe(TEMPLATE["lib/store.js"]);
    expect(next["lib/rules.js"]).toBe(TEMPLATE["lib/rules.js"]);
    expect(next["lib/crypto.js"]).toBe(TEMPLATE["lib/crypto.js"]);
    for (const path of ["index.html", "app.js", "style.css", "config.js", "lib/mine.js"] as const) {
      expect(next[path]).toBe(OLD[path]);
    }
    expect(Object.keys(next).sort()).toEqual([...Object.keys(OLD), "lib/rules.js"].sort());
  });

  test("元の files は変えない（写しを返す）", () => {
    const before = structuredClone(OLD);
    withTemplateLib(OLD, TEMPLATE);
    expect(OLD).toEqual(before);
  });

  test("2回当てても同じ", () => {
    const once = withTemplateLib(OLD, TEMPLATE);
    expect(withTemplateLib(once, TEMPLATE)).toEqual(once);
  });

  test("本物の shift のひな形でも、当てたあとは要らなくなる", () => {
    const template = loadProjectTemplate("shift");
    const old = { ...template, "lib/store.js": "// 古い", "app.js": "// 書きかけ" };
    expect(libUpdateNeeded(old, template)).toBe(true);
    const next = withTemplateLib(old, template);
    expect(libUpdateNeeded(next, template)).toBe(false);
    expect(next["app.js"]).toBe("// 書きかけ");
  });
});
