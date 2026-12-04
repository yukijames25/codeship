import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadSimContent } from "../../../scripts/sim/content";
import { buildSyllabus, checkOffSyllabus, extractFromCode, extractFromItem } from "../../../scripts/sim/syllabus";

const content = loadSimContent(fileURLToPath(new URL("./fixtures-syllabus", import.meta.url)));
const syllabus = buildSyllabus(content);

describe("extractFromCode", () => {
  it("html: タグ名と、インラインの style / script / on* 属性", () => {
    const { constructs, unparsed } = extractFromCode(
      "html",
      `<H1 onclick="alert(1)">a</H1><style>p { margin: 0 }</style><script>let x = 1;</script>`,
    );
    expect(unparsed).toBe(false);
    expect(constructs.tags).toEqual(["h1", "script", "style"]);
    expect(constructs.cssProps).toEqual(["margin"]);
    expect(constructs.js).toEqual(expect.arrayContaining(["call:alert", "VariableDeclaration:let"]));
  });
  it("css: 全角の ； は unparsed で、正規表現でも color は拾う", () => {
    const { constructs, unparsed } = extractFromCode("css", "h1 { color: red； background: blue; }");
    expect(unparsed).toBe(true);
    expect(constructs.cssProps).toContain("color");
  });
  it("js: 演算子・呼び出し・プロパティ", () => {
    const { constructs } = extractFromCode("js", "document.querySelector('p').textContent = 'a'; i++; x && !y;");
    expect(constructs.js).toEqual(
      expect.arrayContaining([
        "call:document.querySelector",
        "prop:textContent",
        "AssignmentExpression:=",
        "UpdateExpression:++",
        "LogicalExpression:&&",
        "UnaryExpression:!",
      ]),
    );
    expect(constructs.js).not.toContain("prop:querySelector");
  });
  it("js: 文法エラーは unparsed で、投げない", () => {
    const r = extractFromCode("js", "let = = ;");
    expect(r.unparsed).toBe(true);
    expect(r.constructs.js).toEqual([]);
  });
});

describe("buildSyllabus", () => {
  it("1日目の課題までは h1 と color があり、for はまだ無い", () => {
    const s = syllabus.get("fx-01-heading")!;
    expect(s.tags).toContain("h1");
    expect(s.cssProps).toContain("color");
    expect(s.js).not.toContain("ForStatement");
  });
  it("2日目の課題には for とコンソールの書き方が加わる", () => {
    expect(syllabus.get("fx-02-loop")!.js).toEqual(
      expect.arrayContaining(["ForStatement", "VariableDeclaration:let", "UpdateExpression:++", "call:console.log"]),
    );
  });
  it("9日目の項目にも、コードを足さずに値がある", () => {
    expect(syllabus.has("day9-extra")).toBe(true);
    expect(syllabus.has("fx-09-extra")).toBe(true);
    expect(syllabus.get("fx-09-extra")!.js).toContain("ForStatement");
  });
  it("extractFromItem は課題の starter も見る", () => {
    const a = content.assignments.find((x) => x.id === "fx-01-heading")!;
    const c = extractFromItem({ kind: "assignment", assignment: { ...a, starter: { html: "<nav></nav>", css: "", js: "" } } });
    expect(c.tags).toContain("nav");
  });
});

describe("checkOffSyllabus", () => {
  it("教材に無い while と < を見つける。for は出てこない", () => {
    const r = checkOffSyllabus(syllabus, "fx-02-loop", { html: "", css: "", js: "let i=0; while(i<3){i++}" });
    expect(r.js).toContain("WhileStatement");
    expect(r.js).toContain("BinaryExpression:<");
    expect(r.js).not.toContain("ForStatement");
  });
  it("文法エラーの提出物は unparsed", () => {
    const r = checkOffSyllabus(syllabus, "fx-02-loop", { html: "", css: "", js: "for (" });
    expect(r.unparsed).toContain("js");
  });
  it("知らない課題 id は投げる", () => {
    expect(() => checkOffSyllabus(syllabus, "nope", { html: "", css: "", js: "" })).toThrow();
  });
});
