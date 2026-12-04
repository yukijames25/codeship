import { describe, expect, test } from "vitest";
import { MAX_DOM_VALUE_CHARS } from "@/config/limits";
import { toDomFacts, type DomProbes } from "@/lib/runner/dom";

const probes: DomProbes = {
  selectors: ["h1", "ul > li"],
  css: [
    { selector: "h1", property: "color" },
    { selector: null, property: "color" },
  ],
};

describe("toDomFacts", () => {
  test("probes にあるものだけを残す", () => {
    const facts = toDomFacts(
      {
        selectorCounts: [
          { selector: "h1", count: 1 },
          { selector: "p", count: 3 },
          { selector: "ul > li", count: 2 },
        ],
        cssDecls: [
          { selector: "h1", property: "color", value: "red" },
          { selector: null, property: "color", value: "red" },
          { selector: "p", property: "color", value: "blue" },
          { selector: "h1", property: "padding", value: "1px" },
        ],
      },
      probes,
    );
    expect(facts).toEqual({
      selectorCounts: [
        { selector: "h1", count: 1 },
        { selector: "ul > li", count: 2 },
      ],
      cssDecls: [
        { selector: "h1", property: "color", value: "red" },
        { selector: null, property: "color", value: "red" },
      ],
    });
  });

  test("count が 0 以上の整数でなければ落とす", () => {
    const facts = toDomFacts(
      {
        selectorCounts: [
          { selector: "h1", count: -1 },
          { selector: "h1", count: 1.5 },
          { selector: "h1", count: "1" },
          { selector: "h1", count: Number.NaN },
          { selector: "h1", count: 0 },
        ],
        cssDecls: [],
      },
      probes,
    );
    expect(facts?.selectorCounts).toEqual([{ selector: "h1", count: 0 }]);
  });

  test("形のおかしい項目は落とす", () => {
    const facts = toDomFacts(
      {
        selectorCounts: [null, "h1", { selector: 1, count: 1 }],
        cssDecls: [null, { selector: "h1", property: "color" }, { selector: "h1", property: "color", value: 1 }],
      },
      probes,
    );
    expect(facts).toEqual({ selectorCounts: [], cssDecls: [] });
  });

  test("1,000 文字の値は 200 文字に切る", () => {
    const facts = toDomFacts(
      { selectorCounts: [], cssDecls: [{ selector: "h1", property: "color", value: "x".repeat(1000) }] },
      probes,
    );
    expect(facts?.cssDecls[0].value).toHaveLength(MAX_DOM_VALUE_CHARS);
    expect(MAX_DOM_VALUE_CHARS).toBe(200);
  });

  test("オブジェクトでなければ undefined", () => {
    for (const v of [undefined, null, 1, "x", true]) {
      expect(toDomFacts(v, probes)).toBeUndefined();
    }
  });

  test('セレクタ "__proto__" でも Object.prototype に触れない', () => {
    const facts = toDomFacts(
      {
        selectorCounts: [{ selector: "__proto__", count: 1 }],
        cssDecls: [{ selector: "__proto__", property: "polluted", value: "yes" }],
      },
      { selectors: ["__proto__"], css: [{ selector: "__proto__", property: "polluted" }] },
    );
    expect(facts).toEqual({
      selectorCounts: [{ selector: "__proto__", count: 1 }],
      cssDecls: [{ selector: "__proto__", property: "polluted", value: "yes" }],
    });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty("count");
  });
});
