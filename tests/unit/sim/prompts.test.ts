import { describe, expect, it } from "vitest";
import { KICKOFF_PROMPT, PERSONAS, learnerSystemPrompt, resumePrompt, type PersonaId } from "../../../scripts/sim/prompts";

describe("learnerSystemPrompt", () => {
  it("3人のペルソナがある", () => {
    expect([...PERSONAS]).toEqual(["literal", "skimmer", "ime"]);
  });

  for (const p of ["literal", "skimmer", "ime"] as const) {
    describe(p, () => {
      const text = learnerSystemPrompt(p);
      it("共通の約束を含む", () => {
        for (const w of ["notes.md", "メンターに聞く", "sim course", "教材の例をまねる", "- おわり"]) {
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
    expect(learnerSystemPrompt("ime")).toContain("全角");
    expect(learnerSystemPrompt("skimmer")).toContain("見出し");
    expect(learnerSystemPrompt("literal")).toContain("そのまま");
  });

  it("知らないペルソナは例外", () => {
    expect(() => learnerSystemPrompt("x" as PersonaId)).toThrow();
  });
});

describe("prompts", () => {
  it("最初の指示", () => {
    expect(KICKOFF_PROMPT).toBe("codeship で、プログラミングの勉強を始めます。まず sim course で、学ぶ順の一覧を見てください。");
  });
  it("メンターの返事", () => {
    expect(resumePrompt("ヒント")).toBe("メンターからの返事です:\nヒント\n\n続きから進めてください。");
  });
});
