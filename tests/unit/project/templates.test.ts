import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateFiles } from "@/lib/project/files";
import { loadProjectTemplate, TEMPLATE_IDS, type TemplateId } from "@/lib/project/templates";

const ORIGINAL_DIR = path.join(process.cwd(), "templates/shift-privacy");
const LIB_FILES = ["crypto.js", "store.js", "supabase-backend.js", "local-backend.js"];

describe("loadProjectTemplate", () => {
  it.each(TEMPLATE_IDS)("%s は validateFiles を通る", (id: TemplateId) => {
    expect(validateFiles(loadProjectTemplate(id))).toMatchObject({ ok: true });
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

  it("app.js は処理の途中で押されたボタンを無視する（合言葉を決める2回押しで職場が2つできない）", () => {
    const app = loadProjectTemplate("shift")["app.js"];
    expect(app).toMatch(/async function guarded\([^)]*\) \{\n\s*if \(busy\) return;\n\s*setBusy\(true\);/);
    expect(app).toMatch(/finally \{\n\s*setBusy\(false\);/);
    expect(app).toContain("button.disabled = value;");
    // 時間のかかる処理は、すべて guarded を通す
    for (const fn of ["onTrial", "onLogin", "onSetup", "onUnlock", "onStaff", "onShift", "onLogout"]) {
      const body = app.slice(app.indexOf(`function ${fn}()`));
      expect(body.slice(0, body.indexOf("\n}\n")), fn).toContain("return guarded(");
    }
  });

  it("app.js は毎回同じ職場（いちばん古いもの）をひらく", () => {
    const app = loadProjectTemplate("shift")["app.js"];
    const fn = app.slice(app.indexOf("async function findWorkspaceId()"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    expect(body).toContain('.from("workspaces")');
    expect(body).toContain('.order("created_at", { ascending: true })');
    expect(body).toContain(".limit(1)");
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
