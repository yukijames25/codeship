import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// docs/setup.md はメンターが上から順に見る、本番準備のただ1つの手順書。
// 開発期（シフト管理アプリ）の手順書・AI の接続の確認ページへの道しるべが抜けていないかを見る。
const text = fs.readFileSync(path.join(process.cwd(), "docs/setup.md"), "utf8");

function sectionFrom(heading: RegExp): string {
  const m = text.match(heading);
  if (!m || m.index === undefined) return "";
  const rest = text.slice(m.index + m[0].length);
  const next = rest.search(/^#{2,3} /m);
  return next < 0 ? rest : rest.slice(0, next);
}

describe("本番準備の手順書（docs/setup.md）", () => {
  it("第13項の確かめ方は、まずメンターの「AI の接続を確かめる」（/mentor/ai-check）を使う", () => {
    const s13 = sectionFrom(/^### 13\. .*$/m);
    expect(s13).toContain("/mentor/ai-check");
    expect(s13).toContain("AI の接続を確かめる");
    expect(s13.indexOf("/mentor/ai-check")).toBeLessThan(s13.indexOf("AI にレビューしてもらう"));
  });

  it("開発期（シフト管理アプリ）の手順書・README への道しるべがある", () => {
    for (const p of [
      "docs/shift-supabase-setup.md",
      "templates/shift-privacy/README.md",
      "templates/shift-app-answer/README.md",
    ]) {
      expect(text, p).toContain(p);
    }
    // 道すじのステップは番号でなく名前で指す（docs/shift-supabase-setup.md と同じ決まり）
    expect(text).toContain("Supabase でログインする");
    expect(text).not.toMatch(/ステップ\s*[0-9０-９]/);
  });

  it("後片付けの SQL は基礎期のデータだけ。開発期に進めたテストユーザーは削除して作り直すと書く", () => {
    const s9 = sectionFrom(/^### 9\. .*$/m);
    expect(s9).toMatch(/開発期/);
    expect(s9).toMatch(/削除して.*作り直す|作り直す/);
  });

  it("tests/browser/project.spec.ts は開発側の確認で、本番の学習者では流さないと書く", () => {
    expect(text).toContain("tests/browser/project.spec.ts");
    expect(text).toMatch(/project\.spec\.ts[^\n]*本番の学習者[^\n]*流さない|本番の学習者[^\n]*流さない[^\n]*project\.spec\.ts/);
  });

  it("「main にはまだアプリが無い」という古い書き方が残っていない", () => {
    expect(text).not.toContain("今の main ブランチにはまだアプリが無いので");
    expect(text).not.toMatch(/（アプリは開発用ブランチで作成中。/);
  });
});
