import { describe, expect, test } from "vitest";
import { parseReflectionText } from "@/lib/grading/reflection-result";
import { REFLECTION_FALLBACK_NOTE } from "@/lib/screen-text";

type Item = { id?: unknown; fits?: unknown; mistakeId?: unknown; note?: unknown };

function json(...items: Item[]): string {
  return JSON.stringify({
    criteria: items.map((i) => ({ id: "reflection", mistakeId: null, note: "よく書けています。", ...i })),
  });
}

describe("parseReflectionText", () => {
  test("正しい JSON（``` の囲みも外す）を読む", () => {
    const body = json({ fits: true, note: "問いに自分のコードの言葉で答えています。" });
    const want = [
      {
        criterionId: "reflection",
        fits: true,
        mistakeId: null,
        note: "問いに自分のコードの言葉で答えています。",
        noteReplaced: false,
      },
    ];
    expect(parseReflectionText(body, ["reflection"], [], "")).toEqual(want);
    expect(parseReflectionText("```json\n" + body + "\n```", ["reflection"], [], "")).toEqual(want);
    expect(parseReflectionText("```\n" + body + "\n```", ["reflection"], [], "")).toEqual(want);
  });

  test("基準の並びは渡した criterionIds の順にそろえる", () => {
    const r = parseReflectionText(
      json({ id: "b", fits: false }, { id: "a", fits: true }),
      ["a", "b"],
      [],
      "",
    );
    expect(r?.map((v) => [v.criterionId, v.fits])).toEqual([
      ["a", true],
      ["b", false],
    ]);
  });

  test("基準が足りない・重複・fits が真偽でない → null", () => {
    expect(parseReflectionText(json({ id: "a", fits: true }), ["a", "b"], [], "")).toBeNull();
    expect(
      parseReflectionText(json({ id: "a", fits: true }, { id: "a", fits: false }), ["a"], [], ""),
    ).toBeNull();
    expect(parseReflectionText(json({ fits: "true" }), ["reflection"], [], "")).toBeNull();
    expect(parseReflectionText(json({}), ["reflection"], [], "")).toBeNull();
    expect(parseReflectionText(json({ fits: 1 }), ["reflection"], [], "")).toBeNull();
  });

  test("JSON として読めない・criteria の形が違う → null", () => {
    expect(parseReflectionText("not json", ["reflection"], [], "")).toBeNull();
    expect(parseReflectionText("", ["reflection"], [], "")).toBeNull();
    expect(parseReflectionText("[]", ["reflection"], [], "")).toBeNull();
    expect(parseReflectionText("null", ["reflection"], [], "")).toBeNull();
    expect(parseReflectionText(JSON.stringify({ criteria: "x" }), ["reflection"], [], "")).toBeNull();
    expect(parseReflectionText(JSON.stringify({}), ["reflection"], [], "")).toBeNull();
  });

  test("知らない id は捨て、残りがちょうど渡した集まりなら使う", () => {
    const r = parseReflectionText(
      json({ id: "reflection", fits: true }, { id: "score", fits: true }, { id: 3, fits: false }),
      ["reflection"],
      [],
      "",
    );
    expect(r).toHaveLength(1);
    expect(r?.[0]).toMatchObject({ criterionId: "reflection", fits: true });
  });

  test("渡した基準が空のときは null（判定するものが無い）", () => {
    expect(parseReflectionText(JSON.stringify({ criteria: [] }), [], [], "")).toBeNull();
  });

  test("mistakeId が候補に無い → null に直す（判定は活かす）", () => {
    const cands = ["misconception-a", "misconception-b"];
    expect(
      parseReflectionText(json({ fits: false, mistakeId: "misconception-b" }), ["reflection"], cands, "")?.[0],
    ).toMatchObject({ fits: false, mistakeId: "misconception-b" });
    expect(
      parseReflectionText(json({ fits: false, mistakeId: "made-up" }), ["reflection"], cands, "")?.[0],
    ).toMatchObject({ fits: false, mistakeId: null });
    expect(
      parseReflectionText(json({ fits: false, mistakeId: 7 }), ["reflection"], cands, "")?.[0],
    ).toMatchObject({ fits: false, mistakeId: null });
    const noField = JSON.stringify({ criteria: [{ id: "reflection", fits: false, note: "ひとこと。" }] });
    expect(parseReflectionText(noField, ["reflection"], cands, "")?.[0]).toMatchObject({
      fits: false,
      mistakeId: null,
      note: "ひとこと。",
      noteReplaced: false,
    });
  });

  test("note が空・120 文字超・書き写し 30 文字以上・``` を含む → 決まった文で noteReplaced: true", () => {
    const r = parseReflectionText(json({ fits: false, note: "x".repeat(121) }), ["reflection"], [], "");
    expect(r?.[0]).toMatchObject({ fits: false, note: REFLECTION_FALLBACK_NOTE.violated, noteReplaced: true });

    const okCases: Item[] = [
      { fits: true, note: "" },
      { fits: true, note: "   " },
      { fits: true, note: null },
      { fits: true, note: 5 },
      { fits: true, note: "コードは ```js\nx\n``` です。" },
    ];
    for (const item of okCases) {
      expect(parseReflectionText(json(item), ["reflection"], [], "")?.[0]).toMatchObject({
        fits: true,
        note: REFLECTION_FALLBACK_NOTE.ok,
        noteReplaced: true,
      });
    }
    const missing = JSON.stringify({ criteria: [{ id: "reflection", fits: true }] });
    expect(parseReflectionText(missing, ["reflection"], [], "")?.[0]).toMatchObject({
      note: REFLECTION_FALLBACK_NOTE.ok,
      noteReplaced: true,
    });

    const learner = "for 文で配列の中身を順番に取り出して、合計を変数 total に足していきました。";
    const copied = parseReflectionText(json({ fits: true, note: learner }), ["reflection"], [], learner);
    expect(copied?.[0]).toMatchObject({ note: REFLECTION_FALLBACK_NOTE.ok, noteReplaced: true });
  });

  test("ちょうど 120 文字・短い重なりの note はそのまま使う", () => {
    const n120 = "あ".repeat(120);
    expect(parseReflectionText(json({ fits: true, note: n120 }), ["reflection"], [], "")?.[0]).toMatchObject({
      note: n120,
      noteReplaced: false,
    });
    const learner = "for 文で配列の中身を順番に取り出して、合計を変数 total に足していきました。";
    const note = "for 文で配列を順番に見ていることが書けています。";
    expect(parseReflectionText(json({ fits: true, note }), ["reflection"], [], learner)?.[0]).toMatchObject({
      note,
      noteReplaced: false,
    });
  });

  test("note の前後の空白は落とす", () => {
    expect(
      parseReflectionText(json({ fits: true, note: "  合っています。 \n" }), ["reflection"], [], "")?.[0].note,
    ).toBe("合っています。");
  });
});
