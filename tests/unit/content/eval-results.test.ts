import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  formatAgreement,
  mergeEvalResults,
  parseEvalResults,
  readEvalResults,
  serializeEvalResults,
  type EvalResults,
} from "@/lib/content/eval-results";

const OLD = "2026-12-10T01:00:00.000Z";
const NOW = "2026-12-11T03:00:00.000Z";

describe("mergeEvalResults", () => {
  test("測った課題だけ上書きし、測っていない課題は前のまま残す", () => {
    const existing: EvalResults = {
      "js-04-if": { matched: 5, total: 10, measuredAt: OLD },
      "css-01-color": { matched: 9, total: 10, measuredAt: OLD },
    };
    const merged = mergeEvalResults(existing, [["js-04-if", { matched: 9, total: 10 }]], NOW);
    expect(merged).toEqual({
      "css-01-color": { matched: 9, total: 10, measuredAt: OLD },
      "js-04-if": { matched: 9, total: 10, measuredAt: NOW },
    });
    // 前の記録は変えない
    expect(existing["js-04-if"].matched).toBe(5);
  });

  test("Map も渡せる。キーは課題 id の順に並ぶ（書くたびに同じ並び）", () => {
    const measured = new Map([
      ["js-04-if", { matched: 1, total: 2 }],
      ["css-01-color", { matched: 2, total: 2 }],
    ]);
    const merged = mergeEvalResults({ "html-01-heading": { matched: 1, total: 1, measuredAt: OLD } }, measured, NOW);
    expect(Object.keys(merged)).toEqual(["css-01-color", "html-01-heading", "js-04-if"]);
  });

  test("total が 0 の課題は上書きしない", () => {
    const existing: EvalResults = { "js-04-if": { matched: 5, total: 10, measuredAt: OLD } };
    expect(mergeEvalResults(existing, [["js-04-if", { matched: 0, total: 0 }]], NOW)).toEqual(existing);
    expect(mergeEvalResults({}, [["js-04-if", { matched: 0, total: 0 }]], NOW)).toEqual({});
  });

  test("書いた文字列を読みもどすと同じになる", () => {
    const merged = mergeEvalResults({}, [["a-1", { matched: 19, total: 20 }]], NOW);
    const text = serializeEvalResults(merged);
    expect(text.endsWith("\n")).toBe(true);
    expect(parseEvalResults(text)).toEqual(merged);
  });
});

describe("parseEvalResults / readEvalResults", () => {
  test("形が違えばエラー", () => {
    expect(() => parseEvalResults("{")).toThrow(/JSON を読めません/);
    expect(() => parseEvalResults("[]")).toThrow(/形式/);
    expect(() => parseEvalResults('{"a":{"matched":3,"total":2,"measuredAt":"2026-12-11T00:00:00Z"}}')).toThrow(/形式/);
    expect(() => parseEvalResults('{"a":{"matched":1,"total":2,"measuredAt":"きのう"}}')).toThrow(/形式/);
    expect(() => parseEvalResults('{"a":{"matched":1,"total":2,"measuredAt":"2026-12-11T00:00:00Z","x":1}}')).toThrow(/形式/);
  });

  test("ファイルが無ければ空、壊れていればファイルの場所つきのエラー", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-results-"));
    try {
      const file = path.join(dir, "_eval-results.json");
      expect(readEvalResults(file)).toEqual({});
      fs.writeFileSync(file, "not json");
      expect(() => readEvalResults(file)).toThrow(file);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("formatAgreement", () => {
  test("割合・件数・日本時間の日付を出す", () => {
    expect(formatAgreement({ matched: 19, total: 20, measuredAt: NOW })).toBe("95%（19/20, 12/11）");
  });

  test("日付は日本時間（UTC の 12/10 16:00 は 12/11）", () => {
    expect(formatAgreement({ matched: 1, total: 3, measuredAt: "2026-12-10T16:00:00.000Z" })).toBe("33%（1/3, 12/11）");
  });

  test("記録が無ければ「未測定」", () => {
    expect(formatAgreement(undefined)).toBe("未測定");
  });
});
