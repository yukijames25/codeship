import { describe, expect, it } from "vitest";
import { loadAllPhases, type PhaseId } from "@/lib/content/phase";
import {
  blankAriaLabel,
  headingKey,
  parseTemplate,
  TemplateShapeError,
  type Part,
} from "@/lib/phases/structured";

const phases = loadAllPhases();
function shapeOf(id: PhaseId) {
  return parseTemplate(phases.find((p) => p.id === id)!.template);
}

describe("parseTemplate", () => {
  it("企画: 5 つの節と、作るアプリの文＋項目 3 つ", () => {
    const shape = shapeOf("plan");
    expect(shape.title).toBe("企画");
    expect(shape.root.parts).toEqual([]);
    expect(shape.sections.map((s) => s.heading)).toEqual([
      "困りごと（一文で）",
      "作るアプリ",
      "作る範囲",
      "使う場所",
      "職場の許可と名前の守り方",
    ]);
    expect(shape.sections[0].parts).toEqual([{ kind: "text", key: "s0.p0", hint: "誰が、どんなことで困っているか" }]);
    expect(shape.sections[1].parts).toEqual([
      { kind: "text", key: "s1.p0", hint: "どんなアプリで、困りごとを楽にするか" },
      { kind: "item", key: "s1.p1", label: "入力するもの" },
      { kind: "item", key: "s1.p2", label: "一覧にするもの" },
      { kind: "item", key: "s1.p3", label: "保存するもの" },
    ]);
    expect(shape.sections[2].parts).toEqual([]);
    expect(shape.sections[2].subsections.map((s) => s.heading)).toEqual(["最初に作るもの", "今回は作らないもの"]);
    expect(shape.sections[2].subsections.map((s) => s.parts)).toEqual([
      [{ kind: "list", key: "s2.u0.p0", ordered: false, label: null, example: null }],
      [{ kind: "list", key: "s2.u1.p0", ordered: false, label: null, example: null }],
    ]);
    expect(shape.sections[2].repeat).toBeNull();
    expect(shape.sections[3].parts).toEqual([{ kind: "text", key: "s3.p0", hint: "自分だけで使う / 職場のみんなで使う" }]);
    expect(shape.sections[4].parts).toEqual([
      { kind: "text", key: "s4.p0", hint: "職場で使うなら: 誰に許可をもらったか。名前をどう守るか" },
    ]);
  });

  it("要件定義: 使う人ごとにできることは増やせるまとまり、画面の見出しに ○ が 1 つ", () => {
    const shape = shapeOf("requirements");
    expect(shape.sections[0].parts).toEqual([
      { kind: "list", key: "s0.p0", ordered: false, label: null, example: null },
    ]);
    expect(shape.sections[1].parts).toEqual([]);
    expect(shape.sections[1].repeat).toEqual({
      key: "s1.r",
      placeholder: "（使う人{n}）",
      nameLabel: "使う人",
      minEntries: 2,
      parts: [{ kind: "list", key: "p0", ordered: false, label: null, example: null }],
    });
    expect(shape.sections[2].subsections.map((s) => s.heading)).toEqual(["必須", "できれば"]);
    expect(shape.sections[3].heading).toBe("画面（全部で ○ 画面）");
    expect(shape.sections[3].headingPieces).toEqual(["画面（全部で ", " 画面）"]);
    expect(shape.sections[3].parts[0]).toEqual({ kind: "list", key: "s3.p0", ordered: true, label: null, example: null });
  });

  it("設計: 画面の下書きとデータは増やせるまとまり、画面の移り方は例の形つきの一覧、構成は固定の小節 2 つ", () => {
    const shape = shapeOf("design");
    expect(shape.sections[0].repeat).toMatchObject({
      key: "s0.r",
      placeholder: "（画面{n}の名前）",
      nameLabel: "画面の名前",
      minEntries: 2,
    });
    expect(shape.sections[1].parts[0]).toEqual({
      kind: "list",
      key: "s1.p0",
      ordered: false,
      label: null,
      example: "（画面）→（ボタンやリンク）→（画面）",
    });
    expect(shape.sections[2].repeat).toEqual({
      key: "s2.r",
      placeholder: "（しまうものの名前）",
      nameLabel: "しまうものの名前",
      minEntries: 1,
      parts: [
        { kind: "item", key: "p0", label: "項目" },
        { kind: "item", key: "p1", label: "例" },
      ],
    });
    expect(shape.sections[3].subsections.map((s) => s.heading)).toEqual(["試作（codeship の中）", "本番化（Supabase で共有）"]);
    expect((shape.sections[3].subsections[0].parts[0] as Extract<Part, { kind: "text" }>).hint).toBe(
      "画面はどこで動き、データをどこにしまうか",
    );
  });

  it("タスク分解: 節は無く、はじめに書き込む所・決まった文・表", () => {
    const shape = shapeOf("tasks");
    expect(shape.title).toBe("タスク分解");
    expect(shape.sections).toEqual([]);
    expect(shape.root.parts.map((p) => p.kind)).toEqual(["blanks", "fixed", "table"]);
    const [blanks, fixed, table] = shape.root.parts;
    expect(blanks).toMatchObject({ kind: "blanks", key: "root.p0", pieces: ["残り日数: ", " 日（試作 ", " 日 + 本番化 ", " 日）"] });
    expect(fixed).toEqual({ kind: "fixed", line: "やることの頭に「試作:」か「本番化:」を書きます。" });
    expect(table).toEqual({
      kind: "table",
      key: "root.p2",
      header: ["日", "やること", "できたと分かること"],
      separator: "|---|---|---|",
      seed: [
        ["1日目", "試作:", ""],
        ["2日目", "試作:", ""],
        ["3日目", "試作:", ""],
        ["4日目", "本番化:", ""],
      ],
    });
  });

  it("振り返り: ラベル付きの一覧 2 つ、項目 3 つ、一覧、説明の無い文", () => {
    const shape = shapeOf("retro");
    expect(shape.sections[0].parts).toEqual([
      { kind: "list", key: "s0.p0", ordered: false, label: "作ったもの", example: null },
      { kind: "list", key: "s0.p1", ordered: false, label: "作らなかったもの（と、その理由）", example: null },
    ]);
    expect(shape.sections[1].parts).toEqual([
      { kind: "item", key: "s1.p0", label: "何が起きた？" },
      { kind: "item", key: "s1.p1", label: "何を試した？" },
      { kind: "item", key: "s1.p2", label: "どう乗り越えた？" },
    ]);
    expect(shape.sections[2].parts).toEqual([{ kind: "list", key: "s2.p0", ordered: false, label: null, example: null }]);
    expect(shape.sections[3].parts).toEqual([{ kind: "text", key: "s3.p0", hint: null }]);
  });

  it("blankAriaLabel は「直前の語（直後の語）」", () => {
    const pieces = ["残り日数: ", " 日（試作 ", " 日 + 本番化 ", " 日）"];
    expect(blankAriaLabel(pieces, 0)).toBe("残り日数（日）");
    expect(blankAriaLabel(pieces, 1)).toBe("試作（日）");
    expect(blankAriaLabel(pieces, 2)).toBe("本番化（日）");
    expect(blankAriaLabel(["画面（全部で ", " 画面）"], 0)).toBe("全部で（画面）");
  });

  it("headingKey は最後の（…）だけ取る", () => {
    expect(headingKey("困りごと（一文で）")).toBe("困りごと");
    expect(headingKey("試作（codeship の中）")).toBe("試作");
    expect(headingKey("作ったもの／作らなかったもの")).toBe("作ったもの／作らなかったもの");
  });

  it("読めないひな形は TemplateShapeError", () => {
    for (const t of [
      "# a\n\n#### b\n",
      "# a\n\n## b\n### c\n### （d1）\n",
      "# a\n\n## b\nラベル:\n\n## c\n",
      "# ひな形\n困りごと:",
      "# a\n\n## b\n（x）\n\n（y）\n- z\n（w）\n",
    ]) {
      expect(() => parseTemplate(t), t).toThrow(TemplateShapeError);
    }
  });
});
