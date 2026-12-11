import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// シフトのアプリの手順書・README・プライバシーの設計書が、版2（シフト希望）の形に合っているかを見る。
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

const SETUP = "docs/shift-supabase-setup.md";
const PRIVACY_README = "templates/shift-privacy/README.md";
const ANSWER_README = "templates/shift-app-answer/README.md";
const PRIVACY_SPEC = "docs/superpowers/specs/2026-12-04-shift-app-privacy.md";
const DOCS = [SETUP, PRIVACY_README, ANSWER_README, PRIVACY_SPEC];

// tests/unit/project/templates.test.ts と同じ形。テスト用の @example.test だけは許す。
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/g;

const NEW_TABLES = ["staff_links", "claim_blocks", "shift_periods", "required_weekdays", "required_dates"];

// store.js が出している部品の名前（学習者が呼ぶもの）。
function storeExports(): string[] {
  const text = read("templates/shift-privacy/store.js");
  return [...text.matchAll(/^export async function (\w+)\(/gm)].map((m) => m[1]);
}

// README の「## 見出し」から次の「## 」までを切り出す。
function section(text: string, heading: string): string {
  const start = text.indexOf(`## ${heading}`);
  if (start < 0) return "";
  const rest = text.slice(start + 3);
  const next = rest.search(/\n## /);
  return next < 0 ? rest : rest.slice(0, next);
}

describe("手順書（docs/shift-supabase-setup.md）", () => {
  const text = read(SETUP);

  it("道すじのステップを番号で指さない（名前で書く）", () => {
    expect(text).not.toMatch(/ステップ\s*[0-9０-９]/);
    expect(text).not.toMatch(/[0-9０-９]+\s*つのステップ/);
    expect(text).toContain("Supabase でログインする");
  });

  it("上げる SQL・確かめの SQL・新しい表5つが出てくる", () => {
    for (const word of ["upgrade-002-requests.sql", "verify-002.sql", "schema.sql", ...NEW_TABLES]) {
      expect(text, word).toContain(word);
    }
  });

  it("関数の権限をしめる SQL（upgrade-003）と、その確かめ（verify-003）が出てくる", () => {
    expect(text).toContain("upgrade-003-function-grants.sql");
    expect(text).toContain("verify-003.sql");
    expect(text).toMatch(/^##+ 3-b\. .*関数の権限をしめる/m);
    expect(text).toContain("先に upgrade-002 を流してください");
  });

  it("「古い形から上げる」の節がある", () => {
    expect(text).toMatch(/^##+ .*古い形から上げる/m);
  });

  it("手の確かめの (1)〜(15) が全部ある", () => {
    for (let i = 1; i <= 15; i++) expect(text, `(${i})`).toContain(`(${i})`);
  });

  it("「メールに名前を入れない」を必ず守ることにしている", () => {
    expect(text).toMatch(/必ず守る/);
    expect(text).toMatch(/メールに名前を入れない/);
  });

  it("困ったときに、名前のひもづけを外す SQL と、えらび直しを許す SQL がある", () => {
    expect(text).toMatch(/delete from (public\.)?staff_links/);
    expect(text).toMatch(/delete from (public\.)?claim_blocks/);
  });

  it("名前をえらぶ順（店長が名前を足す → 本人がえらぶ）と、上げる日に全員がえらぶことを書いている", () => {
    expect(text).toContain("自分の名前をえらぶ");
    expect(text).toContain("店長の前で");
  });
});

describe("templates/shift-privacy/README.md", () => {
  const text = read(PRIVACY_README);

  it("API の表に、store.js の部品の名前が全部ある", () => {
    const api = section(text, "部品（store.js）");
    expect(api, "「## 部品（store.js）」の節").not.toBe("");
    const names = storeExports();
    expect(names.length).toBeGreaterThan(20);
    // 表の1列めは `名前(引数…)` の形で書く。
    for (const name of names) expect(api, name).toMatch(new RegExp(`\\|\\s*\`${name}[\`(]`));
  });

  it("ファイルの一覧に rules.js・upgrade・verify がある", () => {
    for (const word of ["rules.js", "upgrade-002-requests.sql", "verify-002.sql"]) expect(text, word).toContain(word);
  });

  it("新しい表5つが出てくる", () => {
    for (const t of NEW_TABLES) expect(text, t).toContain(t);
  });

  it("お試しの releaseStaff はえらび直しを止めず、止めるのは本番の DB だけだと書いてある", () => {
    expect(text).toMatch(/お試しモードの `releaseStaff` は[^\n]*えらび直すのを止めません[^\n]*本番の DB だけ/);
  });
});

describe("templates/shift-app-answer/README.md", () => {
  const text = read(ANSWER_README);

  it("ステップを番号や数で指さない", () => {
    expect(text).not.toMatch(/ステップ\s*[0-9０-９]/);
    expect(text).not.toMatch(/[0-9０-９7七]+\s*つのステップ/);
  });
});

describe("プライバシーの設計書（2026-12-04）", () => {
  const text = read(PRIVACY_SPEC);

  it("「限界」に、ひもづけで平文に増えるものと、メールに名前が入っていたときのことを足している", () => {
    const limits = section(text, "限界");
    expect(limits).toContain("staff_links");
    expect(limits).toMatch(/メール/);
    expect(limits).toMatch(/アカウント/);
  });
});

describe("4つの文書", () => {
  it.each(DOCS)("%s に本物らしいメールアドレスが無い", (rel) => {
    const found = (read(rel).match(EMAIL_RE) ?? []).filter((m) => !m.endsWith("@example.test"));
    expect(found).toEqual([]);
  });
});
