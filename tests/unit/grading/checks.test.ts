import { describe, expect, test } from "vitest";
import type { Check } from "@/lib/content/schema";
import { runCheck, type CheckInput } from "@/lib/grading/checks";
import { EMPTY_RUN_RESULT, LOOP_LIMIT_ERROR } from "@/lib/runner/srcdoc";

function input(p: Partial<Omit<CheckInput, "run">> & { run?: Partial<CheckInput["run"]> } = {}): CheckInput {
  const { run, ...rest } = p;
  return { html: "", css: "", js: "", reflection: "", ...rest, run: { ...EMPTY_RUN_RESULT, ...run } };
}

describe("js_uses / js_not_uses", () => {
  test("js_uses ok / violated", () => {
    const c = { type: "js_uses", node: "ForStatement" } as const;
    expect(runCheck(c, input({ js: "for(let i=0;i<3;i++){}" })).status).toBe("ok");
    expect(runCheck(c, input({ js: "let a=1" })).status).toBe("violated");
  });
  test("js_not_uses ok / violated", () => {
    const c = { type: "js_not_uses", node: "WhileStatement" } as const;
    expect(runCheck(c, input({ js: "let a=1" })).status).toBe("ok");
    expect(runCheck(c, input({ js: "while(false){}" })).status).toBe("violated");
  });
  const LOOSE_NOTE = "構文エラーがあるので、読み取れたところで判定しました（1行目）";
  const fullwidthFor = "for (let i = 1; i <= 10; i++) { console.log(i)；}";
  test("構文エラーがあっても、読み取れたところで js_not_uses を判定し note を付ける", () => {
    const o = runCheck({ type: "js_not_uses", node: "WhileStatement" }, input({ js: fullwidthFor }));
    expect(o).toEqual({ status: "ok", note: LOOSE_NOTE });
  });
  test("構文エラーがあっても、読み取れた for 文は js_uses で ok（note つき）", () => {
    const o = runCheck({ type: "js_uses", node: "ForStatement" }, input({ js: fullwidthFor }));
    expect(o).toEqual({ status: "ok", note: LOOSE_NOTE });
  });
  test("構文エラーがあっても、読み取れた + は js_uses BinaryExpression で ok（note つき）", () => {
    const o = runCheck({ type: "js_uses", node: "BinaryExpression" }, input({ js: 'let a = "x" + 1；' }));
    expect(o).toEqual({ status: "ok", note: LOOSE_NOTE });
  });
  test("for が読み取れないときは js_uses を違反にし、note を付ける", () => {
    const o = runCheck({ type: "js_uses", node: "ForStatement" }, input({ js: "fro (let i=1;i<=10;i++){}" }));
    expect(o).toEqual({ status: "violated", note: LOOSE_NOTE });
  });
  test("note の行番号は script として読んだときのエラーの行", () => {
    const o = runCheck({ type: "js_not_uses", node: "WhileStatement" }, input({ js: "a\nb\nfor(" }));
    expect(o.note).toBe("構文エラーがあるので、読み取れたところで判定しました（3行目）");
  });
  test("node が配列なら「どれか」: do-while は [WhileStatement, DoWhileStatement] の違反", () => {
    const c: Check = { type: "js_not_uses", node: ["WhileStatement", "DoWhileStatement"] };
    expect(runCheck(c, input({ js: "do { } while (false)" }))).toEqual({ status: "violated" });
    expect(runCheck(c, input({ js: "while (false) {}" }))).toEqual({ status: "violated" });
    expect(runCheck(c, input({ js: "for (;false;) {}" }))).toEqual({ status: "ok" });
  });
  test("module としてなら解析できるコードは通る", () => {
    const c = { type: "js_uses", node: "ImportDeclaration" } as const;
    expect(runCheck(c, input({ js: "import x from 'y'" })).status).toBe("ok");
  });
});

describe("console_equals", () => {
  const c: Check = { type: "console_equals", lines: ["1", "2"] };
  test("ok（前後の空白は無視）", () => {
    expect(runCheck(c, input({ run: { logs: [" 1", "2 "] } })).status).toBe("ok");
  });
  test("violated", () => {
    expect(runCheck(c, input({ run: { logs: ["1", "3"] } })).status).toBe("violated");
    expect(runCheck(c, input({ run: { logs: ["1"] } })).status).toBe("violated");
  });
  test("前後の全角の空白は消さない（半角の空白・タブ・改行だけ無視）", () => {
    const one: Check = { type: "console_equals", lines: ["1"] };
    expect(runCheck(one, input({ run: { logs: ["1\u3000"] } })).status).toBe("violated");
    expect(runCheck(one, input({ run: { logs: ["\u30001"] } })).status).toBe("violated");
    expect(runCheck(one, input({ run: { logs: [" 1\t"] } })).status).toBe("ok");
    expect(runCheck(one, input({ run: { logs: ["\r\n1\n"] } })).status).toBe("ok");
  });
  test("時間切れは違反", () => {
    expect(runCheck(c, input({ run: { logs: ["1", "2"], timedOut: true } }))).toEqual({
      status: "violated",
      note: "実行が止まらなかったので中断しました",
    });
  });
  test("ループ上限エラーは違反", () => {
    const o = runCheck(c, input({ run: { logs: ["1", "2"], errors: [LOOP_LIMIT_ERROR] } }));
    expect(o).toEqual({ status: "violated", note: "実行が止まらなかったので中断しました" });
  });
});

describe("text_includes", () => {
  const c = { type: "text_includes", text: "こんにちは 世界" } as const;
  test("ok（空白を正規化）", () => {
    expect(runCheck(c, input({ run: { bodyText: "A こんにちは \n  世界 B" } })).status).toBe("ok");
  });
  test("violated", () => {
    expect(runCheck(c, input({ run: { bodyText: "さようなら" } })).status).toBe("violated");
  });
});

describe("html_has", () => {
  test("ok / violated / min", () => {
    const html = "<h1>a</h1><p>x</p><p>y</p>";
    expect(runCheck({ type: "html_has", selector: "h1" }, input({ html })).status).toBe("ok");
    expect(runCheck({ type: "html_has", selector: "h2" }, input({ html })).status).toBe("violated");
    expect(runCheck({ type: "html_has", selector: "p", min: 2 }, input({ html })).status).toBe("ok");
    expect(runCheck({ type: "html_has", selector: "p", min: 3 }, input({ html })).status).toBe("violated");
  });
  test("不正なセレクタでも例外を投げない", () => {
    const o = runCheck({ type: "html_has", selector: "<<<" }, input({ html: "<p></p>" }));
    expect(o.status).toBe("violated");
  });
  test("dom があれば、ブラウザが数えた数を使う", () => {
    const run = { dom: { selectorCounts: [{ selector: "h1", count: 0 }], cssDecls: [] } };
    expect(runCheck({ type: "html_has", selector: "h1" }, input({ html: "<h1>a</h1>", run })).status).toBe("violated");
  });
  test("dom にセレクタが無ければ、HTML を読んで数える", () => {
    const run = { dom: { selectorCounts: [{ selector: "p", count: 0 }], cssDecls: [] } };
    expect(runCheck({ type: "html_has", selector: "h1" }, input({ html: "<h1>a</h1>", run })).status).toBe("ok");
  });
  test("max: 数が max を超えると違反", () => {
    const c = { type: "html_has", selector: "h1 p", max: 0 } as const;
    const dom = (count: number) => ({ selectorCounts: [{ selector: "h1 p", count }], cssDecls: [] });
    expect(runCheck(c, input({ run: { dom: dom(1) } })).status).toBe("violated");
    expect(runCheck(c, input({ run: { dom: dom(0) } })).status).toBe("ok");
    expect(runCheck(c, input({ html: "<h1>a<p>b</p></h1>" })).status).toBe("violated");
    expect(runCheck(c, input({ html: "<h1>a</h1><p>b</p>" })).status).toBe("ok");
  });
  test("min と max の両方", () => {
    const c = { type: "html_has", selector: "p", min: 1, max: 2 } as const;
    expect(runCheck(c, input({ html: "<p>a</p><p>b</p>" })).status).toBe("ok");
    expect(runCheck(c, input({ html: "<p>a</p><p>b</p><p>c</p>" })).status).toBe("violated");
    expect(runCheck(c, input({ html: "" })).status).toBe("violated");
  });
});

describe("css_has", () => {
  const css = "h1 {\n color: red;\n}\n.a  .b { margin: 0 }";
  test("property のみ", () => {
    expect(runCheck({ type: "css_has", property: "color" }, input({ css })).status).toBe("ok");
    expect(runCheck({ type: "css_has", property: "padding" }, input({ css })).status).toBe("violated");
  });
  test("selector 指定（空白正規化）", () => {
    expect(runCheck({ type: "css_has", property: "margin", selector: ".a .b" }, input({ css })).status).toBe("ok");
    expect(runCheck({ type: "css_has", property: "color", selector: ".a .b" }, input({ css })).status).toBe("violated");
  });
  test("構文エラーは違反＋note", () => {
    const o = runCheck({ type: "css_has", property: "color" }, input({ css: "h1 { color: red" }));
    expect(o.status).toBe("violated");
    expect(o.note).toMatch(/CSS/);
  });
});

describe("css_has（ブラウザが読んだ値 run.dom を使う）", () => {
  const facts = (...decls: [string | null, string, string][]) => ({
    dom: { selectorCounts: [], cssDecls: decls.map(([selector, property, value]) => ({ selector, property, value })) },
  });
  const h1Color: Check = { type: "css_has", property: "color", selector: "h1" };

  test("値が読まれていれば ok", () => {
    const run = facts(["h1", "color", "red"], [null, "color", "red"]);
    expect(runCheck(h1Color, input({ css: "h1 { color: red; }", run }))).toEqual({ status: "ok" });
  });
  test("値が読まれていなければ違反＋読まれなかった書き方の note", () => {
    const run = facts(["h1", "color", ""], [null, "color", ""]);
    expect(runCheck(h1Color, input({ css: "h1 { color: rad; }", run }))).toEqual({
      status: "violated",
      note: "`color: rad` はブラウザに読まれませんでした",
    });
  });
  test("全角の ： も note に出す", () => {
    const run = facts(["p", "padding", ""], [null, "padding", ""]);
    const c: Check = { type: "css_has", property: "padding", selector: "p" };
    expect(runCheck(c, input({ css: "p { padding：20px; }", run }))).toEqual({
      status: "violated",
      note: "`padding：20px` はブラウザに読まれませんでした",
    });
  });
  test("ほかのセレクタで読まれていれば、違反でも note は出さない", () => {
    const run = facts(["h1", "color", ""], [null, "color", "red"]);
    expect(runCheck(h1Color, input({ css: "p { color: red; }", run }))).toEqual({ status: "violated" });
  });
  test("コメントの中の書き方は note に出さない", () => {
    const run = facts([null, "color", ""]);
    const c: Check = { type: "css_has", property: "color" };
    expect(runCheck(c, input({ css: "/* color: red */", run }))).toEqual({ status: "violated" });
  });
  test("property の配列は、どれか1つが読まれていれば ok", () => {
    const run = facts([null, "margin", ""], [null, "padding", "10px"]);
    const c: Check = { type: "css_has", property: ["margin", "padding"] };
    expect(runCheck(c, input({ css: "p { padding: 10px; }", run })).status).toBe("ok");
    const none = facts([null, "margin", ""], [null, "padding", ""]);
    expect(runCheck(c, input({ css: "p { margin: 10; }", run: none }))).toEqual({
      status: "violated",
      note: "`margin: 10` はブラウザに読まれませんでした",
    });
  });
  test("dom が無ければ、これまでどおり CSS を読んで判定する", () => {
    expect(runCheck(h1Color, input({ css: "h1{color:red}" })).status).toBe("ok");
    expect(runCheck(h1Color, input({ css: "h1{color:red" })).status).toBe("violated");
  });
  test("dom にプロパティが無ければ、CSS を読んで判定する（配列も）", () => {
    const run = facts(["h1", "color", "red"]);
    const c: Check = { type: "css_has", property: ["margin", "padding"] };
    expect(runCheck(c, input({ css: "p { padding: 1px }", run })).status).toBe("ok");
    expect(runCheck(c, input({ css: "p { border: 0 }", run })).status).toBe("violated");
  });
});

describe("regex", () => {
  test("match / no_match と対象", () => {
    const m = { type: "regex", target: "reflection", pattern: "初期化", violatedWhen: "no_match" } as const;
    expect(runCheck(m, input({ reflection: "初期化する" })).status).toBe("ok");
    expect(runCheck(m, input({ reflection: "" })).status).toBe("violated");
    const n = { type: "regex", target: "js", pattern: "eval\\(", flags: "i", violatedWhen: "match" } as const;
    expect(runCheck(n, input({ js: "EVAL(1)" })).status).toBe("violated");
    expect(runCheck(n, input({ js: "1" })).status).toBe("ok");
  });
  test("html はコメントを除いて調べる", () => {
    const c = { type: "regex", target: "html", pattern: "</h1\\s*>", violatedWhen: "no_match" } as const;
    expect(runCheck(c, input({ html: "<h1>a<!-- </h1> -->" })).status).toBe("violated");
    expect(runCheck(c, input({ html: "<h1>a</h1>" })).status).toBe("ok");
  });
  test("js はコメントを除いて調べる", () => {
    const c = {
      type: "regex",
      target: "js",
      pattern: "console\\.log[\\s\\S]*console\\.log",
      violatedWhen: "match",
    } as const;
    expect(runCheck(c, input({ js: "// console.log で表示\nconsole.log(1)" })).status).toBe("ok");
    expect(runCheck(c, input({ js: "/* console.log */ console.log(1)" })).status).toBe("ok");
    expect(runCheck(c, input({ js: "console.log(1)\nconsole.log(2)" })).status).toBe("violated");
  });
  test("js に全角の記号の構文エラーがあっても、メモは判定に使わない", () => {
    const noDirect = {
      type: "regex",
      target: "js",
      pattern: "ミケ[\\s\\S]*ミケ|(?<![\\w$.])4(?![\\w$.])[\\s\\S]*(?<![\\w$.])4(?![\\w$.])",
      violatedWhen: "match",
    } as const;
    const js03 = '// ミケは猫\nlet name = "ミケ"；\nlet age = 4;\nconsole.log(name + "は" + age + "歳です");';
    expect(runCheck(noDirect, input({ js: js03 })).status).toBe("ok");
    const js03b = 'let name = "ミケ";\nlet age = 4; // 年齢は 4\nconsole.log(name + "は" + age + "歳です")；';
    expect(runCheck(noDirect, input({ js: js03b })).status).toBe("ok");
    const oneLog = {
      type: "regex",
      target: "js",
      pattern: "console\\.log[\\s\\S]*console\\.log",
      violatedWhen: "match",
    } as const;
    const js01 = "// console.log で1行ずつ表示する\nfor (let i = 1; i <= 10; i++) ｛\n  console.log(i);\n｝";
    expect(runCheck(oneLog, input({ js: js01 })).status).toBe("ok");
    const noAnswer = {
      type: "regex",
      target: "js",
      pattern: "(?<![\\w.])(?:660|360|300)(?![\\w.])",
      violatedWhen: "match",
    } as const;
    const js02 = "// 答えは 660\nlet total = 120 * 3 + 150 * 2；\nconsole.log(total);";
    expect(runCheck(noAnswer, input({ js: js02 })).status).toBe("ok");
  });
  test("reflection はコメントを除かない", () => {
    const c = { type: "regex", target: "reflection", pattern: "<!--", violatedWhen: "no_match" } as const;
    expect(runCheck(c, input({ reflection: "<!-- はコメント" })).status).toBe("ok");
  });
  test("g フラグでも結果が安定する", () => {
    const c = { type: "regex", target: "html", pattern: "a", flags: "g", violatedWhen: "match" } as const;
    const i = input({ html: "a" });
    expect(runCheck(c, i).status).toBe("violated");
    expect(runCheck(c, i).status).toBe("violated");
  });
});

test("ai は pending", () => {
  expect(runCheck({ type: "ai" }, input()).status).toBe("pending");
});
