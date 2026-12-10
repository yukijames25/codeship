import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const css = read("src/app/globals.css");

/** `@utility name { ... }` の中身（入れ子の { } も含む） */
function utilityBody(name: string): string {
  const start = css.indexOf(`@utility ${name} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error("unclosed");
}

/** ファイルの一番外側（@layer や @utility の外）にある位置か */
function isTopLevel(pos: number): boolean {
  let depth = 0;
  for (let i = 0; i < pos; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}") depth--;
  }
  return depth === 0;
}

describe("タッチ端末（iPhone など）向けの指定", () => {
  it("入力欄とエディタは 16px にして、フォーカスで画面が勝手に拡大しない", () => {
    const re =
      /@media \(pointer: coarse\) \{\s*input,\s*select,\s*textarea,\s*\.cm-editor \{\s*font-size: var\(--text-prose\);\s*\}\s*\}/;
    const m = re.exec(css);
    expect(m).not.toBeNull();
    // Tailwind の utilities より強くするため、@layer の外に置く
    expect(isTopLevel(m!.index)).toBe(true);
  });

  it("拡大を止めるために viewport でピンチ操作を禁じていない", () => {
    const layout = read("src/app/layout.tsx");
    expect(layout).not.toMatch(/maximumScale|userScalable|maximum-scale|user-scalable/);
  });

  it.each(["btn", "btn-sm", "field"])("%s は指で押す端末では 44px の高さになる", (name) => {
    expect(utilityBody(name)).toMatch(/@media \(pointer: coarse\) \{\s*min-height: 2\.75rem;\s*\}/);
  });

  it.each([
    "src/app/_components/nav.tsx",
    "src/app/assignments/[id]/workspace.tsx",
    "src/app/lessons/_components/try-example.tsx",
  ])("%s の小さいリンク・タブは指で押す端末では 44px", (file) => {
    const src = read(file);
    const small = src.match(/min-h-8\b[^"`]*/g) ?? [];
    expect(small.length).toBeGreaterThan(0);
    for (const cls of small) expect(cls).toContain("pointer-coarse:min-h-11");
  });
});
