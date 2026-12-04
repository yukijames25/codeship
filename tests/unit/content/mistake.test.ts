import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import type { Assignment } from "@/lib/content/schema";
import type { GradeResult } from "@/lib/grading/grade";
import {
  checkMistakeRefs,
  compareLabels,
  loadAllMistakeBanks,
  MistakeFileError,
  type MistakeEntry,
} from "@/lib/content/mistake";

const fx = (name: string) => path.join(__dirname, "fixtures", "mistakes", name);

const assignment = (id = "a-1"): Assignment => ({
  id,
  title: "t",
  day: 1,
  order: 0,
  points: 10,
  statement: "s",
  reflectionPrompt: "r",
  writeIn: "js",
  lesson: "l",
  starter: { html: "", css: "", js: "" },
  criteria: [
    { id: "c-1", condition: "c", deduct: 3, explain: "e", check: { type: "text_includes", text: "x" } },
    { id: "c-2", condition: "c", deduct: 3, explain: "e", check: { type: "text_includes", text: "y" } },
    { id: "c-ai", condition: "c", deduct: 4, explain: "e", check: { type: "ai" } },
  ],
  contentVersion: "v",
});

const entry = (hits: string[]): MistakeEntry => ({
  id: "e",
  type: "typo",
  html: "",
  css: "",
  js: "",
  reflection: "",
  hits,
  explain: "x",
});

const result = (violated: string[], pending: string[] = []): GradeResult => ({
  judgments: ["c-1", "c-2", "c-ai"].map((id) => ({
    criterionId: id,
    condition: "c",
    explain: "e",
    deduct: 1,
    status: violated.includes(id) ? "violated" : pending.includes(id) ? "pending" : "ok",
  })),
  score: 0,
  maxScore: 10,
  status: "graded",
});

describe("loadAllMistakeBanks", () => {
  test("読み込み、全角空白と；を壊さない。省略した欄は空になる", () => {
    const banks = loadAllMistakeBanks(fx("valid"));
    expect(banks).toHaveLength(1);
    expect(banks[0].assignmentId).toBe("a-1");
    const full = banks[0].entries.find((e) => e.id === "full-1")!;
    expect(full.js).toBe('console.log("こんにちは")；\n　console.log("a");\n');
    expect(full.js).toContain("　");
    expect(full.js).toContain("；");
    const ok = banks[0].entries.find((e) => e.id === "ok-1")!;
    expect(ok).toMatchObject({ html: "", css: "", reflection: "", hits: [] });
  });

  test("ディレクトリがなければ空", () => {
    expect(loadAllMistakeBanks(fx("does-not-exist"))).toEqual([]);
  });

  test("未知の type はファイル名つきエラー", () => {
    expect(() => loadAllMistakeBanks(fx("bad-type"))).toThrow(MistakeFileError);
    expect(() => loadAllMistakeBanks(fx("bad-type"))).toThrow(/bad-type\/a-1\.yaml/);
  });

  test("同じファイル内の id 重複はエラー", () => {
    expect(() => loadAllMistakeBanks(fx("dup-id"))).toThrow(/重複/);
  });

  test("空白を除くと同じ提出は、両方の id を挙げてエラー", () => {
    expect(() => loadAllMistakeBanks(fx("dup-body"))).toThrow(/one.*two/);
  });

  test("全角空白だけ違う提出は重複にしない", () => {
    const banks = loadAllMistakeBanks(fx("ws-variant"));
    expect(banks[0].entries).toHaveLength(2);
  });

  test("同じ文字列でも置かれたタブが違えば重複にしない", () => {
    expect(loadAllMistakeBanks(fx("tabs"))[0].entries).toHaveLength(2);
  });

  test(".yml ファイルはエラー", () => {
    expect(() => loadAllMistakeBanks(fx("yml"))).toThrow(/拡張子は \.yaml/);
  });

  test("hits の中の重複はエラー", () => {
    expect(() => loadAllMistakeBanks(fx("dup-hits"))).toThrow(/c-1/);
  });

  test("correct に hits があるとエラー", () => {
    expect(() => loadAllMistakeBanks(fx("bad-hits"))).toThrow(/ok-with-hits/);
  });

  test("correct 以外で hits が空だとエラー", () => {
    expect(() => loadAllMistakeBanks(fx("no-hits"))).toThrow(/typo-no-hits/);
  });

  test("ファイル名と assignment が違えばエラー（同じ課題のファイルが2つあると数がずれるため）", () => {
    expect(() => loadAllMistakeBanks(fx("name-mismatch"))).toThrow(MistakeFileError);
    expect(() => loadAllMistakeBanks(fx("name-mismatch"))).toThrow(/name-mismatch\/a-2\.yaml.*a-1/);
  });
});

describe("checkMistakeRefs", () => {
  const banks = () => loadAllMistakeBanks(fx("valid"));

  test("問題がなければ空", () => {
    expect(checkMistakeRefs(banks(), [assignment()])).toEqual([]);
  });

  test("存在しない基準を、ファイル・エントリ・基準の id つきで報告", () => {
    const a = assignment();
    a.criteria = a.criteria.filter((c) => c.id !== "c-1");
    const errors = checkMistakeRefs(banks(), [a]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("a-1.yaml");
    expect(errors[0]).toContain("full-1");
    expect(errors[0]).toContain("c-1");
  });

  test("課題がなければ報告", () => {
    const errors = checkMistakeRefs(banks(), [assignment("other")]);
    expect(errors.some((m) => m.includes("a-1"))).toBe(true);
  });

  test("reflection-mismatch の hits に ai 以外があれば報告", () => {
    const bank = banks()[0];
    const bad = {
      ...bank,
      entries: bank.entries.map((e) => (e.type === "reflection-mismatch" ? { ...e, hits: ["c-ai", "c-1"] } : e)),
    };
    const errors = checkMistakeRefs([bad], [assignment()]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("refl-1");
    expect(errors[0]).toContain("c-1");
  });
});

describe("compareLabels", () => {
  test("違反の集合が ai 以外の hits と同じなら ok", () => {
    expect(compareLabels(assignment(), entry(["c-1", "c-2"]), result(["c-1", "c-2"]))).toEqual({
      ok: true,
      missing: [],
      unexpected: [],
    });
  });

  test("ai は両方向で無視する", () => {
    expect(compareLabels(assignment(), entry(["c-ai"]), result([], ["c-ai"])).ok).toBe(true);
    expect(compareLabels(assignment(), entry(["c-1"]), result(["c-1", "c-ai"])).ok).toBe(true);
  });

  test("missing と unexpected を分けて返す", () => {
    expect(compareLabels(assignment(), entry(["c-1"]), result(["c-2"]))).toEqual({
      ok: false,
      missing: ["c-1"],
      unexpected: ["c-2"],
    });
  });
});

describe("content/mistakes の並び", () => {
  // 見出しの行（# ---------- blind（採点では当たらない） ---------- など）の最初の語を、その節の名前とする
  const SECTION = /^\s*# -{5,} (\S+?)(?:（.*）)? -{5,}\s*$/;
  const ENTRY = /^ {2}- id: (\S+)/;
  const dir = path.join(__dirname, "..", "..", "..", "content", "mistakes");

  test("blind の節には blind- の例だけがあり、misconception- の例は misconception の節にある", () => {
    const misplaced: string[] = [];
    for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".yaml"))) {
      let section: string | null = null;
      fs.readFileSync(path.join(dir, name), "utf8")
        .split("\n")
        .forEach((line, i) => {
          const s = SECTION.exec(line);
          if (s) {
            section = s[1];
            return;
          }
          const e = ENTRY.exec(line);
          if (!e || section === null) return;
          const id = e[1];
          const wrong =
            (section === "blind" && !id.startsWith("blind-")) ||
            (id.startsWith("misconception-") && section !== "misconception");
          if (wrong) misplaced.push(`${name}:${i + 1} ${id}（${section} の節）`);
        });
    }
    expect(misplaced).toEqual([]);
  });
});
