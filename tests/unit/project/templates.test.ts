import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadProjectTemplate, TEMPLATE_IDS, type TemplateId } from "@/lib/project/templates";

// ファイルの規則（Global Constraints の値）。Task 2 の validateFiles と同じ規則をここで確かめる
const PATH_RE = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*\.(html|css|js)$/;
const MAX_FILE_CHARS = 100_000;
const MAX_FILES = 30;
const MAX_TOTAL_CHARS = 500_000;

/** 規則に合わないところを並べる（無ければ空の配列） */
function ruleProblems(files: Record<string, string>): string[] {
  const problems: string[] = [];
  const names = Object.keys(files);
  if (!names.includes("index.html")) problems.push("index.html がありません");
  if (names.length > MAX_FILES) problems.push("ファイルが多すぎます");
  let total = 0;
  for (const name of names) {
    const parts = name.split("/");
    if (parts.length > 2) problems.push(`${name}: フォルダが深すぎます`);
    if (parts.length === 2 && !/^[A-Za-z0-9_-]+$/.test(parts[0])) problems.push(`${name}: フォルダ名`);
    if (!PATH_RE.test(parts[parts.length - 1])) problems.push(`${name}: 名前`);
    if (files[name].length > MAX_FILE_CHARS) problems.push(`${name}: 大きすぎます`);
    total += files[name].length;
  }
  if (total > MAX_TOTAL_CHARS) problems.push("合計が大きすぎます");
  return problems;
}

const ORIGINAL_DIR = path.join(process.cwd(), "templates/shift-privacy");
const LIB_FILES = ["crypto.js", "store.js", "supabase-backend.js", "local-backend.js"];

describe("loadProjectTemplate", () => {
  it.each(TEMPLATE_IDS)("%s はファイルの規則に合う", (id: TemplateId) => {
    expect(ruleProblems(loadProjectTemplate(id))).toEqual([]);
  });

  it("empty は index.html・style.css・app.js の3つ", () => {
    const files = loadProjectTemplate("empty");
    expect(Object.keys(files).sort()).toEqual(["app.js", "index.html", "style.css"]);
    expect(files["index.html"]).toContain('href="style.css"');
    expect(files["index.html"]).toContain('src="app.js"');
  });

  it("shift は決まったファイルだけを持つ（README などは入れない）", () => {
    const files = loadProjectTemplate("shift");
    expect(Object.keys(files).sort()).toEqual(
      ["app.js", "config.js", "index.html", "style.css", ...LIB_FILES.map((f) => `lib/${f}`)].sort(),
    );
  });

  it.each(LIB_FILES)("shift の lib/%s は templates/shift-privacy の元と同じ中身", (name) => {
    const files = loadProjectTemplate("shift");
    expect(files[`lib/${name}`]).toBe(fs.readFileSync(path.join(ORIGINAL_DIR, name), "utf8"));
  });

  it("config.js の URL とキーは空", () => {
    const config = loadProjectTemplate("shift")["config.js"];
    expect(config).toContain('export const SUPABASE_URL = "";');
    expect(config).toContain('export const SUPABASE_ANON_KEY = "";');
  });

  it("app.js は store.js の関数で名前を扱い、合言葉を保存しない", () => {
    const app = loadProjectTemplate("shift")["app.js"];
    expect(app).toMatch(/from "\.\/lib\/store\.js"/);
    for (const fn of ["setupWorkspace", "unlock", "addStaff", "listStaffNames", "addShift"]) {
      expect(app).toContain(`${fn}(`);
    }
    expect(app).toContain('from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm"');
    expect(app).toContain('from "./config.js"');
    // 合言葉や鍵をブラウザに保存したり、送ったりしない
    expect(app).not.toMatch(/\.setItem\s*\(/);
    expect(app).not.toContain("sessionStorage");
    expect(app).not.toContain("document.cookie");
    expect(app).not.toMatch(/fetch\s*\(/);
    // 名前を store.js を通さずに表へ書かない
    expect(app).not.toMatch(/from\(\s*"staff"\s*\)/);
  });

  it("ひな形に本物らしいメールアドレスを書かない", () => {
    for (const id of TEMPLATE_IDS) {
      for (const [name, text] of Object.entries(loadProjectTemplate(id))) {
        expect(text, `${id}/${name}`).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/);
      }
    }
  });

  it("読むたびに新しいオブジェクトを返す（書きかえても次に影響しない）", () => {
    const a = loadProjectTemplate("empty");
    a["index.html"] = "x";
    expect(loadProjectTemplate("empty")["index.html"]).not.toBe("x");
  });
});
