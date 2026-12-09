import { describe, expect, it } from "vitest";
import { hasLongOverlap, parseReviewText } from "@/lib/review/result";

const ids = ["c1", "c2"];
const valid = {
  criteria: [
    { id: "c1", verdict: "ok", reason: "よく書けています。" },
    { id: "c2", verdict: "improve", reason: "少し広すぎます。", question: "最初の1人は誰ですか？" },
  ],
  summary: "全体として良いです。",
};
const body = "あ".repeat(10) + "い".repeat(40) + "う".repeat(10);

describe("parseReviewText", () => {
  it("正しい JSON を読む", () => {
    expect(parseReviewText(JSON.stringify(valid), ids, body)).toEqual(valid);
  });

  it("```json の囲みを外して読む", () => {
    const t = "```json\n" + JSON.stringify(valid) + "\n```";
    expect(parseReviewText(t, ids, body)).toEqual(valid);
  });

  it("基準 id が足りない・余分なら null", () => {
    expect(parseReviewText(JSON.stringify(valid), ["c1"], body)).toBeNull();
    expect(parseReviewText(JSON.stringify(valid), ["c1", "c2", "c3"], body)).toBeNull();
    const dup = { ...valid, criteria: [valid.criteria[0], valid.criteria[0]] };
    expect(parseReviewText(JSON.stringify(dup), ids, body)).toBeNull();
  });

  it("improve に question が無ければ null", () => {
    const bad = {
      ...valid,
      criteria: [valid.criteria[0], { id: "c2", verdict: "improve", reason: "x" }],
    };
    expect(parseReviewText(JSON.stringify(bad), ids, body)).toBeNull();
    const empty = {
      ...valid,
      criteria: [valid.criteria[0], { id: "c2", verdict: "improve", reason: "x", question: "" }],
    };
    expect(parseReviewText(JSON.stringify(empty), ids, body)).toBeNull();
  });

  it("JSON でなければ null", () => {
    expect(parseReviewText("hello", ids, body)).toBeNull();
  });

  it("本文の30字以上の引き写しがあれば null", () => {
    const copied = { ...valid, summary: "引用: " + body.slice(10, 50) };
    expect(parseReviewText(JSON.stringify(copied), ids, body)).toBeNull();
  });

  it("29字の重なりは許す", () => {
    const ok = { ...valid, summary: "引用: " + body.slice(10, 39) };
    expect(parseReviewText(JSON.stringify(ok), ids, body)).not.toBeNull();
  });
});

describe("hasLongOverlap", () => {
  it("空白を詰めて比べる", () => {
    const b = "a b c ".repeat(20);
    expect(hasLongOverlap("x" + "abc".repeat(10) + "y", b)).toBe(true);
  });
});
