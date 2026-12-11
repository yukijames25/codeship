import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";
import { loadAllAssignments, loadExtraAssignments } from "@/lib/content/load";
import type { Assignment } from "@/lib/content/schema";
import type { GradeResult } from "@/lib/grading/grade";
import {
  checkMistakeExamples,
  checkMistakeRefs,
  compareLabels,
  getMistakeBank,
  loadAllMistakeBanks,
  MistakeFileError,
  reflectionCandidates,
  reflectionExamples,
  type MistakeBank,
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
  track: "core",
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

  test("一致率の記録（_eval-results.json）は読まず、.yaml だけを読む", () => {
    const banks = loadAllMistakeBanks(fx("with-eval-results"));
    expect(banks.map((b) => b.assignmentId)).toEqual(["a-1"]);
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

describe("example（手本）", () => {
  const bank = () => loadAllMistakeBanks(fx("examples"))[0];

  test("example: true を読み、無ければ undefined", () => {
    const b = bank();
    expect(b.entries.find((e) => e.id === "ok-a")!.example).toBe(true);
    expect(b.entries.find((e) => e.id === "ok-b")!.example).toBeUndefined();
  });

  test("getMistakeBank は 1 課題だけ読み、2 回目はキャッシュ、無い課題は null（投げない）", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mistake-bank-"));
    try {
      fs.copyFileSync(path.join(fx("examples"), "a-1.yaml"), path.join(dir, "a-1.yaml"));
      // ほかの課題のファイルが壊れていても、読むのは 1 ファイルだけ
      fs.writeFileSync(path.join(dir, "a-9.yaml"), "assignment: [壊れて");
      const first = getMistakeBank("a-1", dir);
      expect(first?.assignmentId).toBe("a-1");
      expect(first?.entries).toHaveLength(7);
      fs.rmSync(path.join(dir, "a-1.yaml"));
      expect(getMistakeBank("a-1", dir)).toBe(first);

      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        expect(getMistakeBank("a-2", dir)).toBeNull();
        expect(getMistakeBank("a-9", dir)).toBeNull();
        expect(getMistakeBank("../a-1", dir)).toBeNull();
        expect(getMistakeBank("a-1", fx("bad-type"))).toBeNull();
        expect(getMistakeBank("a-2", fx("name-mismatch"))).toBeNull();
        expect(spy).toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("reflectionCandidates はプログラムの基準にも当たる例と example を除き、id 順で max 件", () => {
    expect(reflectionCandidates(bank(), ["c-ai"], 6)).toEqual([
      { id: "refl-b", explain: "考察 b の説明です。" },
      { id: "refl-c", explain: "考察 c の説明です。" },
      { id: "refl-d", explain: "考察 d の説明です。" },
    ]);
    expect(reflectionCandidates(bank(), ["c-ai"], 2).map((c) => c.id)).toEqual(["refl-b", "refl-c"]);
    expect(reflectionCandidates(bank(), ["c-ai", "c-1"], 6).map((c) => c.id)).toEqual([
      "both-1",
      "refl-b",
      "refl-c",
      "refl-d",
    ]);
    expect(reflectionCandidates(bank(), [], 6)).toEqual([]);
  });

  test("reflectionExamples は example: true だけ、max 件", () => {
    expect(reflectionExamples(bank(), 3).map((e) => e.id)).toEqual(["ok-a", "refl-a"]);
    expect(reflectionExamples(bank(), 1).map((e) => e.id)).toEqual(["ok-a"]);
    expect(reflectionExamples(bank(), 0)).toEqual([]);
  });

  test("checkMistakeExamples: 4 件 / correct でも考察だけでもない example / 候補 0 件 をそれぞれエラーにする", () => {
    const b = bank();
    expect(checkMistakeExamples([b], [assignment()])).toEqual([]);

    const mark = (ids: string[]): MistakeBank => ({
      ...b,
      entries: b.entries.map((e) => (ids.includes(e.id) ? { ...e, example: true } : e)),
    });

    const four = checkMistakeExamples([mark(["ok-b", "refl-b"])], [assignment()]);
    expect(four).toHaveLength(1);
    expect(four[0]).toContain("a-1");
    expect(four[0]).toContain("3 件");

    const wrongKind = checkMistakeExamples([mark(["both-1"])], [assignment()]);
    expect(wrongKind).toHaveLength(1);
    expect(wrongKind[0]).toContain("both-1");

    const noCandidate = checkMistakeExamples([mark(["refl-b", "refl-c", "refl-d"])], [assignment()]);
    expect(noCandidate.some((m) => m.includes("候補"))).toBe(true);
  });

  test("実際の content/mistakes で checkMistakeExamples が空", () => {
    expect(checkMistakeExamples(loadAllMistakeBanks(), [...loadAllAssignments(), ...loadExtraAssignments()])).toEqual([]);
  });

  test("実際の content/mistakes は、どの課題にも correct の手本 1 件と考察だけの手本がある", () => {
    const assignments = new Map([...loadAllAssignments(), ...loadExtraAssignments()].map((a) => [a.id, a]));
    for (const b of loadAllMistakeBanks()) {
      const ex = b.entries.filter((e) => e.example);
      expect(ex.filter((e) => e.type === "correct"), b.assignmentId).toHaveLength(1);
      const ai = assignments.get(b.assignmentId)!.criteria.filter((c) => c.check.type === "ai").map((c) => c.id);
      expect(ex.filter((e) => e.type !== "correct").length, b.assignmentId).toBeGreaterThanOrEqual(1);
      expect(reflectionCandidates(b, ai, 6).length, b.assignmentId).toBeGreaterThanOrEqual(1);
    }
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
