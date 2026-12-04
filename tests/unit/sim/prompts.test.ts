import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { IME_TARGETS } from "../../../scripts/sim/inject";
import { KICKOFF_PROMPT, PERSONAS, learnerSystemPrompt, resumePrompt, type PersonaId } from "../../../scripts/sim/prompts";

describe("learnerSystemPrompt", () => {
  it("3人のペルソナがある", () => {
    expect([...PERSONAS]).toEqual(["literal", "skimmer", "ime"]);
  });

  for (const p of ["literal", "skimmer", "ime"] as const) {
    describe(p, () => {
      const text = learnerSystemPrompt(p);
      it("共通の約束を含む", () => {
        for (const w of [
          "notes.md",
          "メンターに聞く",
          "sim course",
          "教材の例をまねる",
          "- おわり",
          "報告するためだけに止まってはいけません",
          "sim の命令は1回に1つだけ打ち、結果を読んでから次を打ちます",
          "合言葉",
        ]) {
          expect(text).toContain(w);
        }
      });
      it("リポジトリの場所を教えない", () => {
        for (const w of ["content/", "tests/", "/home/user", "grader", "採点器", "mistake"]) {
          expect(text).not.toContain(w);
        }
      });
    });
  }

  it("共通部分のあとにペルソナが続く", () => {
    expect(learnerSystemPrompt("ime")).toContain("入力の切りかえ");
    expect(learnerSystemPrompt("skimmer")).toContain("見出し");
    expect(learnerSystemPrompt("literal")).toContain("そのまま");
  });

  it("教材に無い知識を使わない決まりと、詰まりの数がある", () => {
    const t = learnerSystemPrompt("literal");
    expect(t).toContain("どこに出ていたか");
    expect(t).toContain("自分の知識でコードを直してはいけません");
    expect(t).toContain("3回続けて提出");
  });

  it("流し読みは「飛ばさない」より優先と書いてある", () => {
    expect(learnerSystemPrompt("skimmer")).toContain("より優先します");
  });

  it("ime の文は、仕組みも記号も教えない", () => {
    const t = fs.readFileSync(new URL("../../../scripts/sim/prompts/persona-ime.md", import.meta.url), "utf8");
    expect(learnerSystemPrompt("ime").endsWith(t.trimEnd())).toBe(true);
    for (const w of ["全角", "半角", "U+3000", "日本語入力", ...Object.values(IME_TARGETS)]) expect(t, w).not.toContain(w);
    for (const w of [
      "キーボードの入力の切りかえを、よく忘れます。",
      "ふだんは気づきません。",
      "実行結果や提出の結果がおかしいときは、ファイルを開いて見直します。",
      "気づいた1か所だけを直して、ほかを残すことがあります。",
    ]) {
      expect(t).toContain(w);
    }
  });

  it("知らないペルソナは例外", () => {
    expect(() => learnerSystemPrompt("x" as PersonaId)).toThrow();
  });
});

describe("prompts", () => {
  it("最初の指示", () => {
    expect(KICKOFF_PROMPT).toBe(
      "codeship で、プログラミングの勉強を始めます。まず sim course で、学ぶ順の一覧を見てください。" +
        "一覧の順に進めて、ぜんぶ満点になって notes.md に「- おわり」と書くか、「メンターに聞く」で止まるまで、続けてください。",
    );
  });
  it("メンターの返事", () => {
    expect(resumePrompt("ヒント")).toBe("メンターからの返事です:\nヒント\n\n続きから進めてください。");
  });
});
