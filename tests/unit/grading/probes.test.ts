import { describe, expect, test } from "vitest";
import {
  MAX_DOM_CSS_DECLS,
  MAX_DOM_PROPERTY_CHARS,
  MAX_DOM_SELECTOR_CHARS,
  MAX_DOM_SELECTORS,
} from "@/config/limits";
import { getAssignment, loadAllAssignments, loadExtraAssignments } from "@/lib/content/load";
import { jsNodes, probesFor } from "@/lib/grading/probes";

const byId = (id: string) => {
  const a = getAssignment(id);
  if (!a) throw new Error(`課題 ${id} がありません`);
  return a;
};

describe("probesFor", () => {
  test("html-01: html_has のセレクタだけ", () => {
    expect(probesFor(byId("html-01-heading"))).toEqual({ selectors: ["h1", "p", "h1 p"], css: [] });
  });

  test("css-01: css_has はセレクタ付きと null の2つ", () => {
    expect(probesFor(byId("css-01-color"))).toEqual({
      selectors: [],
      css: [
        { selector: "h1", property: "color" },
        { selector: null, property: "color" },
      ],
    });
  });

  test("mini: セレクタの無い css_has は null の probe がプロパティごとに1回だけ", () => {
    const p = probesFor(byId("mini-01-profile"));
    const space = ["margin", "padding", "margin-top", "margin-right", "margin-bottom", "margin-left"];
    space.push("padding-top", "padding-right", "padding-bottom", "padding-left");
    expect(p?.css).toEqual(["color", ...space].map((property) => ({ selector: null, property })));
    expect(p?.selectors).toEqual(["h1", "p", "ul > li"]);
  });

  test("js-01: 調べるものが無ければ null", () => {
    expect(probesFor(byId("js-01-loop"))).toBeNull();
  });

  test("プロパティは小文字にし、重複は最初の順で1つにする", () => {
    const base = byId("css-01-color");
    const p = probesFor({
      ...base,
      criteria: [
        { id: "a", condition: "c", deduct: 1, explain: "e", check: { type: "css_has", property: "COLOR", selector: "h1" } },
        { id: "b", condition: "c", deduct: 1, explain: "e", check: { type: "css_has", property: "color", selector: "h1" } },
        { id: "c", condition: "c", deduct: 1, explain: "e", check: { type: "html_has", selector: "p" } },
        { id: "d", condition: "c", deduct: 1, explain: "e", check: { type: "html_has", selector: "p", min: 2 } },
      ],
    });
    expect(p).toEqual({
      selectors: ["p"],
      css: [
        { selector: "h1", property: "color" },
        { selector: null, property: "color" },
      ],
    });
  });

  test("property が配列なら、プロパティごとに probe を作り、null の probe も足す", () => {
    const base = byId("css-01-color");
    const p = probesFor({
      ...base,
      criteria: [
        {
          id: "a",
          condition: "c",
          deduct: 1,
          explain: "e",
          check: { type: "css_has", property: ["Margin", "padding"], selector: "p" },
        },
      ],
    });
    expect(p).toEqual({
      selectors: [],
      css: [
        { selector: "p", property: "margin" },
        { selector: null, property: "margin" },
        { selector: "p", property: "padding" },
        { selector: null, property: "padding" },
      ],
    });
  });

  test("すべての課題で上限の中に収まり、JSON にしても同じ値になる", () => {
    for (const a of [...loadAllAssignments(), ...loadExtraAssignments()]) {
      const p = probesFor(a);
      if (p === null) continue;
      expect(p.selectors.length, a.id).toBeLessThanOrEqual(MAX_DOM_SELECTORS);
      expect(p.css.length, a.id).toBeLessThanOrEqual(MAX_DOM_CSS_DECLS);
      for (const s of p.selectors) expect(s.length, a.id).toBeLessThanOrEqual(MAX_DOM_SELECTOR_CHARS);
      for (const c of p.css) {
        expect((c.selector ?? "").length, a.id).toBeLessThanOrEqual(MAX_DOM_SELECTOR_CHARS);
        expect(c.property.length, a.id).toBeLessThanOrEqual(MAX_DOM_PROPERTY_CHARS);
      }
      expect(JSON.parse(JSON.stringify(p)), a.id).toEqual(p);
    }
  });
});

describe("jsNodes", () => {
  test("node が文字列なら1つ、配列ならそのすべて", () => {
    expect(jsNodes({ type: "js_uses", node: "ForStatement" })).toEqual(["ForStatement"]);
    expect(jsNodes({ type: "js_not_uses", node: ["WhileStatement", "DoWhileStatement"] })).toEqual([
      "WhileStatement",
      "DoWhileStatement",
    ]);
  });
});
