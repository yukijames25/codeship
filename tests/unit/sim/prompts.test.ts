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
          "sim では試せなかった",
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

  describe("あなたのこと", () => {
    const profile = (p: PersonaId) => {
      const t = learnerSystemPrompt(p);
      expect(t).toContain("## あなたのこと");
      return {
        name: /^- 名前: (.+)$/m.exec(t)?.[1],
        likes: /^- 好きなもの: (.+)$/m.exec(t)?.[1],
        color: /^- 好きな色: (.+)$/m.exec(t)?.[1],
      };
    };
    it("3人とも、名前・好きなもの3つ・好きな色がある", () => {
      for (const p of PERSONAS) {
        const { name, likes, color } = profile(p);
        expect(name, p).toBeTruthy();
        expect(likes?.split("、"), p).toHaveLength(3);
        expect(color, p).toBeTruthy();
      }
    });
    it("名前は3人ともちがい、「ゆき」ではない", () => {
      const names = PERSONAS.map((p) => profile(p).name);
      expect(new Set(names).size).toBe(3);
      for (const n of names) expect(n).not.toContain("ゆき");
    });
    it("literal は例をそのままコピーする癖を残し、「あなたの◯◯」のときだけ自分の情報を使う", () => {
      const t = learnerSystemPrompt("literal");
      expect(t).toContain("例に出てくる値（名前、数、文章）は、自分の言葉に変えずに、そのままコピーします");
      expect(t).toContain("課題に「あなたの◯◯」とはっきり書いてあるときだけ使います。そうでなければ、例の値をそのまま写します。");
    });
    it("literal だけ、ファイルの中身は自分で開いて読んだものだけを信じる", () => {
      const line = "自分でファイルを開いて読んだときに見えたものだけを信じます";
      expect(learnerSystemPrompt("literal")).toContain(line);
      expect(learnerSystemPrompt("skimmer")).not.toContain(line);
      expect(learnerSystemPrompt("ime")).not.toContain(line);
    });
    it("skimmer と ime は、課題で自分の情報を使う", () => {
      for (const p of ["skimmer", "ime"] as const) {
        expect(learnerSystemPrompt(p)).toContain("課題で、あなたの名前や好きなものを書くときは、ここに書いてあることを使います。");
      }
    });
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
