import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { runCommand, writeKeepingMtime, type SimDeps, type SimRun } from "../../../scripts/sim/app";
import { loadSimContent } from "../../../scripts/sim/content";
import {
  IME_CSS_KIND,
  IME_PERSONA,
  IME_TARGETS,
  MISTAKE_ATTEMPTS,
  SLIP_KINDS,
  injectImeCss,
  injectImeMistakes,
  injectSlip,
  isSlipKey,
  mistakeSeed,
  undoInjections,
  type InjectedMistake,
  type MistakeFiles,
} from "../../../scripts/sim/inject";
import { readJsonl, readState } from "../../../scripts/sim/state";
import { loadAllAssignments } from "../../../src/lib/content/load";
import { EMPTY_RUN_RESULT } from "../../../src/lib/runner/srcdoc";
import { readSolution } from "../../helpers/solutions";

// ime のペルソナに、日本語入力のままのまちがい（日本語のすぐあとの全角の記号）を道具で入れる

const empty = { injected: [], fixed: [] };
const files = (p: Partial<{ html: string; css: string; js: string }>) => ({ html: "", css: "", js: "", ...p });

/** 日本語のすぐあとに、変える対象の記号がたくさん来る文 */
const MANY = Array.from({ length: 40 }, (_, i) => `<p>あ${i}</p><p>ご</p>`).join("\n");

describe("injectImeMistakes", () => {
  it("同じ種なら同じ結果になる", () => {
    const a = injectImeMistakes(files({ html: MANY }), mistakeSeed(IME_PERSONA, "x", 1), empty);
    const b = injectImeMistakes(files({ html: MANY }), mistakeSeed(IME_PERSONA, "x", 1), empty);
    expect(a).toEqual(b);
    expect(a.injected.length).toBeGreaterThan(0);
  });

  it("場所ごとに 1/2 なので、全部は変えない。種が変われば結果も変わる", () => {
    const a = injectImeMistakes(files({ html: MANY }), mistakeSeed(IME_PERSONA, "x", 1), empty);
    const b = injectImeMistakes(files({ html: MANY }), mistakeSeed(IME_PERSONA, "x", 2), empty);
    const c = injectImeMistakes(files({ html: MANY }), mistakeSeed(IME_PERSONA, "y", 1), empty);
    // 候補は「ご<」が 40 か所（「0<」などは日本語のあとでない）
    expect(a.injected.length).toBeGreaterThan(5);
    expect(a.injected.length).toBeLessThan(35);
    expect(b.files.html).not.toBe(a.files.html);
    expect(c.files.html).not.toBe(a.files.html);
  });

  it("日本語のすぐあとの記号だけを、対応する全角にする", () => {
    const src = [
      'console.log("ミケ");',
      "let a = 1; // コメント: x",
      "<p>海 です</p>",
      "h1 { color: red; } /* 赤{ */",
      "。(、)「;」:",
    ].join("\n");
    // 全部変える種を探す（場所が少ないので、すぐ見つかる）
    const all = (n: number) => injectImeMistakes(files({ js: src }), mistakeSeed(IME_PERSONA, "all", n), empty);
    const candidates = 9;
    let r = all(1);
    for (let n = 2; r.injected.length < candidates; n++) r = all(n);
    expect(r.files.js).toBe(
      [
        'console.log("ミケ”);',
        "let a = 1; // コメント： x",
        "<p>海　です＜/p>",
        "h1 { color: red; } /* 赤｛ */",
        "。（、）「；」：",
      ].join("\n"),
    );
    expect(r.injected.map((m) => `${m.from}${m.to}`).sort()).toEqual(
      ['"”', ":：", " \u3000", "<＜", "{｛", "(（", ")）", ";；", ":："].sort(),
    );
  });

  it("対応表は ( ) ; : \" / < > { } と半角スペース", () => {
    expect(Object.keys(IME_TARGETS).sort()).toEqual([" ", '"', "(", ")", "/", ":", ";", "<", ">", "{", "}"].sort());
    expect(IME_TARGETS[" "]).toBe("　");
    expect(IME_TARGETS['"']).toBe("”");
  });

  it("入れた全角のあとは、日本語のあととみなさない（二度かけても変わらない）", () => {
    const seed = mistakeSeed(IME_PERSONA, "x", 1);
    const once = injectImeMistakes(files({ html: MANY, js: "a = 'あ  ';" }), seed, empty);
    const memory = { injected: once.injected.map((m) => m.key), fixed: [] };
    const twice = injectImeMistakes(once.files, seed, memory);
    expect(twice.files).toEqual(once.files);
    expect(twice.injected).toEqual([]);
    expect(twice.fixed).toEqual([]);
  });

  it("学習者が半角に直した場所は、もう変えない（種が変わっても）", () => {
    const src = files({ html: MANY });
    const first = injectImeMistakes(src, mistakeSeed(IME_PERSONA, "x", 1), empty);
    const memory = { injected: first.injected.map((m) => m.key), fixed: [] as string[] };
    // 学習者が全部直して、半角に戻した
    const again = injectImeMistakes(src, mistakeSeed(IME_PERSONA, "x", 2), memory);
    expect(again.fixed.sort()).toEqual([...memory.injected].sort());
    const fixedKeys = new Set(again.fixed);
    expect(again.injected.filter((m) => fixedKeys.has(m.key))).toEqual([]);
    // 次の回も、直した場所は変えない
    const third = injectImeMistakes(src, mistakeSeed(IME_PERSONA, "x", 3), { injected: [], fixed: again.fixed });
    expect(third.injected.filter((m) => fixedKeys.has(m.key))).toEqual([]);
  });

  it("最初のコード（starter）と同じ行は変えない。学習者が書いた行だけを変える", () => {
    const starter = files({ html: "<h1>ごはん</h1>\n<p>カレーです。</p>\n", css: "/* ここに書きます */\n" });
    const learner = Array.from({ length: 20 }, (_, i) => `<p>ねこ${i}</p>`).join("\n");
    const src = files({ html: starter.html + learner, css: starter.css + "h1 { color: red; } /* 赤 */" });
    let changedLearnerLine = false;
    for (let n = 1; n <= 20; n++) {
      const r = injectImeMistakes(src, mistakeSeed(IME_PERSONA, "x", n), empty, starter);
      const out = r.files.html.split("\n");
      expect(out.slice(0, 2)).toEqual(["<h1>ごはん</h1>", "<p>カレーです。</p>"]);
      expect(r.files.css.split("\n")[0]).toBe("/* ここに書きます */");
      expect(r.injected.every((m) => !(m.file === "html" && m.line <= 2) && !(m.file === "css" && m.line === 1))).toBe(true);
      if (r.injected.length > 0) changedLearnerLine = true;
    }
    expect(changedLearnerLine).toBe(true);
    // starter が無ければ、同じ行も候補になる（starter の行が守られているのは starter のおかげ）
    const bare = Array.from({ length: 20 }, (_, n) =>
      injectImeMistakes(files({ html: starter.html }), mistakeSeed(IME_PERSONA, "x", n + 1), empty),
    );
    expect(bare.some((r) => r.injected.length > 0)).toBe(true);
  });

  it("starter の行でも、前に入れて学習者が直した場所は、直したと数える", () => {
    const starter = files({ html: "<p>ごはん</p>" });
    const key = "html:ん<#0";
    const r = injectImeMistakes(starter, mistakeSeed(IME_PERSONA, "x", 1), { injected: [key], fixed: [] }, starter);
    expect(r.fixed).toEqual([key]);
    expect(r.injected).toEqual([]);
  });

  it("本物の課題: starter と同じ行は、模範解答に入れても変わらない（1回目と2回目の種）", () => {
    const touched: string[] = [];
    for (const a of loadAllAssignments()) {
      const starter = files(a.starter);
      for (const attempt of [1, 2]) {
        const seed = mistakeSeed(IME_PERSONA, a.id, attempt);
        // starter そのままなら、何も変えない
        expect(injectImeMistakes(starter, seed, empty, starter).injected, a.id).toEqual([]);
        // starter が無いと変わってしまう課題を集める（このテストが空振りしていないことの確かめ）
        if (attempt === 1 && injectImeMistakes(starter, seed, empty).injected.length > 0) touched.push(a.id);
        const fx = readSolution(a.id);
        if (!fx) continue;
        const sol = files({ html: fx.html, css: fx.css, js: fx.js });
        const r = injectImeMistakes(sol, seed, empty, starter);
        for (const key of ["html", "css", "js"] as const) {
          const starterLines = new Set(starter[key].split("\n"));
          const before = sol[key].split("\n");
          const after = r.files[key].split("\n");
          before.forEach((line, i) => {
            if (starterLines.has(line)) expect(after[i], `${a.id} ${key}:${i + 1}`).toBe(line);
          });
        }
      }
    }
    // r1 で見つかった css-01・css-02 の starter は、starter が無いと変わる。ここで守られていることを確かめる
    expect(touched).toEqual(expect.arrayContaining(["css-01-color", "css-02-box"]));
  });

  it("日本語が無ければ何も変えない", () => {
    const src = files({ html: "<h1>Hello</h1>", css: "h1 { color: red; }", js: 'console.log("a");' });
    const r = injectImeMistakes(src, mistakeSeed(IME_PERSONA, "x", 1), empty);
    expect(r.files).toEqual(src);
    expect(r.injected).toEqual([]);
  });
});

// 全ペルソナに、見えにくいうっかりを1つだけ入れる

/** その種類が選ばれる種を探して、injectSlip をかける */
function slipOfKind(f: MistakeFiles, kind: string, starter?: MistakeFiles) {
  for (let n = 1; n <= 500; n++) {
    const r = injectSlip(f, mistakeSeed("literal", "slip", n), null, starter);
    if (r.injected?.key.includes(`:${kind}#`)) return r;
  }
  throw new Error(`${kind} が選ばれる種がありません`);
}

/** うっかりの候補がたくさんある html と css */
const SLIPPY = files({
  html: Array.from({ length: 10 }, (_, i) => `<h1>見出し${i}</h1>\n<ul class="a">\n  <li>${i}</li>\n</ul>`).join("\n"),
  css: Array.from({ length: 10 }, (_, i) => `.c${i} { color: red; padding: ${i}px; }`).join("\n"),
});

describe("injectSlip", () => {
  it("種類は7つ", () => {
    expect([...SLIP_KINDS]).toEqual([
      "css-drop-brace",
      "css-drop-semicolon",
      "html-drop-slash",
      "html-h1-hl",
      "html-ideographic-space",
      "js-drop-paren",
      "js-off-by-one",
    ]);
  });

  it.each([
    ["css-drop-brace", { css: "h1 { color: red; }\np { color: blue; }\n" }, "h1 { color: red; \np { color: blue; }\n"],
    ["css-drop-semicolon", { css: "p { color: red; padding: 8px; }\n" }, "p { color: red padding: 8px; }\n"],
    ["html-drop-slash", { html: "<h1>ゆき</h1>\n" }, "<h1>ゆき<h1>\n"],
    ["html-h1-hl", { html: "<h1>ゆき</h1>\n" }, "<hl>ゆき</h1>\n"],
    ["html-ideographic-space", { html: "<p>やあ</p>\n" }, "<p\u3000>やあ</p>\n"],
    ["js-drop-paren", { js: 'console.log("a");\n' }, 'console.log("a";\n'],
    ["js-off-by-one", { js: "for (let i = 1; i <= 10; i++) {\n  x(i);\n}\n" }, "for (let i = 1; i < 10; i++) {\n  x(i);\n}\n"],
  ] as const)("%s だけが選ばれたら、決まった形に変える", (kind, p, expected) => {
    const src = files(p);
    const r = slipOfKind(src, kind);
    const file = "css" in p ? "css" : "js" in p ? "js" : "html";
    expect(r.files[file]).toBe(expected);
    for (const other of ["html", "css", "js"] as const) if (other !== file) expect(r.files[other]).toBe("");
    const before = src[file].split("\n");
    const after = expected.split("\n");
    const line = before.findIndex((l, i) => l !== after[i]) + 1;
    expect(r.injected).toEqual({ file, line, key: `${file}:${kind}#0`, from: before[line - 1], to: after[line - 1] });
    expect(r.memory).toEqual({ kind, file, key: `${file}:${kind}#0`, after: after[line - 1], fixed: false });
    expect(isSlipKey(r.injected!.key)).toBe(true);
  });

  it("候補が1つだけなら、どの種でもそれを選ぶ（</p> は候補にしない。閉じタグは大文字でも候補）", () => {
    for (let n = 1; n <= 20; n++) {
      const seed = mistakeSeed("skimmer", "x", n);
      expect(injectSlip(files({ html: "<p>やあ</p>" }), seed, null).files.html).toBe("<p\u3000>やあ</p>");
      expect(injectSlip(files({ html: "<LI x>a</LI >" }), seed, null).injected?.key).toMatch(
        /^html:(html-drop-slash|html-ideographic-space)#0$/,
      );
    }
  });

  it("同じ種なら同じ場所を選ぶ。種がちがえば、ちがう場所を選ぶことがある", () => {
    const a = injectSlip(SLIPPY, mistakeSeed("literal", "x", 1), null);
    expect(injectSlip(SLIPPY, mistakeSeed("literal", "x", 1), null)).toEqual(a);
    const keys = new Set(
      Array.from({ length: 30 }, (_, n) => injectSlip(SLIPPY, mistakeSeed("literal", "x", n + 1), null).injected!.key),
    );
    expect(keys.size).toBeGreaterThan(5);
    // html と css の両方から選ばれる
    expect([...keys].some((k) => k.startsWith("html:"))).toBe(true);
    expect([...keys].some((k) => k.startsWith("css:"))).toBe(true);
  });

  it("1回に変えるのは1か所だけ（1行だけが変わる）", () => {
    for (let n = 1; n <= 30; n++) {
      const r = injectSlip(SLIPPY, mistakeSeed("ime", "x", n), null);
      const m = r.injected!;
      const before = SLIPPY[m.file].split("\n");
      const after = r.files[m.file].split("\n");
      expect(after.length).toBe(before.length);
      expect(before.filter((l, i) => l !== after[i])).toEqual([m.from]);
      expect(after[m.line - 1]).toBe(m.to);
      const other = m.file === "html" ? "css" : "html";
      expect(r.files[other]).toBe(SLIPPY[other]);
    }
  });

  it("最初のコードと同じ行と、ファイルの最後の } には入れない", () => {
    const starter = files({ html: "<h1>ごはん</h1>\n<p>カレーです。</p>\n", css: "h1 { color: red; }\n" });
    // 学習者が足したのは、最後の } とその前の ; だけの行（; のあとは } なので候補でない）
    const src = files({ html: starter.html, css: `${starter.css}p { color: blue; }  \n\t` });
    for (let n = 1; n <= 30; n++) {
      const r = injectSlip(src, mistakeSeed("literal", "x", n), null, starter);
      expect(r).toEqual({ files: src, injected: null, memory: null });
    }
    // starter が無ければ、同じ行も候補になる（守られているのは starter のおかげ）
    expect(injectSlip(src, mistakeSeed("literal", "x", 1), null).injected).not.toBeNull();
    // 最後の } のあとに空白でないものがあれば、その } も候補
    expect(injectSlip(files({ css: "p { color: blue }/* x */" }), mistakeSeed("literal", "x", 1), null).injected?.key).toBe(
      "css:css-drop-brace#0",
    );
  });

  it("変えたあとの行が、ファイルのほかの行と同じになる候補には入れない（直したかが見分けられないため）", () => {
    // } だけの行を消すと空の行になる。最後の } のあとにもう1つの規則があっても、空の行はほかにある
    const css = files({ css: "h1 {\n  color: red\n}\n\np {\n  color: blue\n}\n" });
    // </ul> だけの行の / を消すと、開始タグの <ul> の行と同じになる
    const html = files({ html: "<ul>\n<li>a</li>\n</ul>\n" });
    for (let n = 1; n <= 50; n++) {
      const seed = mistakeSeed("literal", "x", n);
      expect(injectSlip(css, seed, null).injected, `css ${n}`).toBeNull();
      const r = injectSlip(html, seed, null);
      expect(r.injected?.from, `html ${n}`).not.toBe("</ul>");
      const after = r.files.html.split("\n");
      expect(after.filter((l) => l === r.injected!.to)).toHaveLength(1);
    }
  });

  it("js-drop-paren: console.log( の行の、最後の ) を消す（1行に1候補。入れ子でも最後）", () => {
    const js = 'console.log(f(1));\nconsole.log("b");\nlet a = f(2);\n';
    const edits = new Set<string>();
    for (let n = 1; n <= 80; n++) {
      const r = injectSlip(files({ js }), mistakeSeed("literal", "p", n), null);
      expect(r.injected?.key).toMatch(/^js:js-drop-paren#[01]$/);
      edits.add(r.files.js);
    }
    expect([...edits].sort()).toEqual(
      ['console.log(f(1);\nconsole.log("b");\nlet a = f(2);\n', 'console.log(f(1));\nconsole.log("b";\nlet a = f(2);\n'].sort(),
    );
  });

  it("js-off-by-one: for ( の行の <= だけを < にする。for の行でなければ変えない", () => {
    const js = "while (i <= 3) { i++; }\nfor (let i = 0; i <= n; i++) {\n  s += i <= 2 ? 1 : 0;\n}\n";
    for (let n = 1; n <= 30; n++) {
      const r = injectSlip(files({ js }), mistakeSeed("literal", "o", n), null);
      expect(r.injected?.key).toBe("js:js-off-by-one#0");
      expect(r.files.js).toBe(js.replace("i <= n", "i < n"));
    }
  });

  it("種類を等しい確率で選ぶ: console.log の行が5つと for の行が1つでも、js-off-by-one が 30% 以上", () => {
    const js = 'console.log("a");\nconsole.log("b");\nconsole.log("c");\nconsole.log("d");\nconsole.log("e");\nfor (let i = 0; i <= n; i++) {\n  x(i);\n}\n';
    const keys = Array.from({ length: 200 }, (_, n) => injectSlip(files({ js }), mistakeSeed("literal", "k", n + 1), null).injected?.key ?? "");
    const off = keys.filter((k) => k === "js:js-off-by-one#0").length;
    expect(off / 200).toBeGreaterThanOrEqual(0.3);
    expect(keys.filter((k) => k.startsWith("js:js-drop-paren")).length).toBeGreaterThan(0);
  });

  it("js の候補があるときは js の種類だけから選ぶ（html・css の種類は選ばない）。js の候補が無ければ html・css から選ぶ", () => {
    const mixed = files({ html: "<h1>a</h1>\n<p>x</p>\n", css: "h1 {\n  color: red;\n  margin: 0;\n}\n", js: 'console.log("a");\n' });
    for (let n = 1; n <= 60; n++) expect(injectSlip(mixed, mistakeSeed("literal", "m", n), null).injected?.file).toBe("js");
    const noJs = files({ html: "<h1>a</h1>\n<p>x</p>\n", css: "h1 {\n  color: red;\n  margin: 0;\n}\n" });
    const picked = new Set<string>();
    for (let n = 1; n <= 80; n++) picked.add(injectSlip(noJs, mistakeSeed("literal", "m", n), null).injected?.file ?? "none");
    expect([...picked].sort()).toEqual(["css", "html"]);
  });

  it("js: コメントの中は候補にしない。console.log( の ) と for の見出しの <= だけを変える", () => {
    const cands = (js: string) => {
      const keys = new Set<string>();
      const outs = new Set<string>();
      for (let n = 1; n <= 40; n++) {
        const r = injectSlip(files({ js }), mistakeSeed("literal", "c", n), null);
        if (r.injected) keys.add(r.injected.key);
        outs.add(r.files.js);
      }
      return { keys, outs };
    };
    expect(cands("// console.log(i) で表示\nlet a = 1;\n").keys.size).toBe(0);
    expect([...cands("console.log(x); // 出力(確認)\n").outs]).toEqual(["console.log(x; // 出力(確認)\n"]);
    expect([...cands("for (let i = 1; i <= 3; i++) { if (a <= b) {} }\n").outs]).toEqual([
      "for (let i = 1; i < 3; i++) { if (a <= b) {} }\n",
    ]);
    expect(cands("for (let i = 1; i < 3; i++) {} // i <= 3 まで\n").keys.size).toBe(0);
  });

  it("js: 同じ種なら同じ結果。starter の行には入れない。変えたあとの行がほかの行と同じなら入れない", () => {
    const js = "// ここに書きます\nfor (let i = 1; i <= 10; i++) {\n  console.log(i);\n}\n";
    const a = injectSlip(files({ js }), mistakeSeed("literal", "j", 1), null);
    expect(injectSlip(files({ js }), mistakeSeed("literal", "j", 1), null)).toEqual(a);
    const starter = files({ js: "console.log(1);\nfor (let i = 1; i <= 10; i++) {\n}\n" });
    expect(injectSlip(files({ js: "console.log(1);\nfor (let i = 1; i <= 10; i++) {\n}\n" }), "s", null, starter).injected).toBeNull();
    // `for (...<...)` が別の行にもあるなら、<= を < にしても見分けられない
    const dup = "for (let i = 1; i < 10; i++) {}\nfor (let i = 1; i <= 10; i++) {}\n";
    expect(injectSlip(files({ js: dup }), "d", null).injected).toBeNull();
  });

  it("js: undoInjections で元に戻る。直したら fixed になる", () => {
    const js = 'for (let i = 1; i <= 10; i++) {\n  console.log(i);\n}\nconsole.log("end");\n';
    for (let n = 1; n <= 20; n++) {
      const r = injectSlip(files({ js }), mistakeSeed("literal", "u", n), null);
      expect(r.files.js).not.toBe(js);
      expect(undoInjections(r.files.js, "js", [r.injected!])).toBe(js);
      expect(injectSlip(files({ js }), mistakeSeed("literal", "u", 99), r.memory)).toEqual({
        files: files({ js }),
        injected: null,
        memory: { ...r.memory!, fixed: true },
      });
    }
  });

  it("html と css のうっかりでは、js は変わらない", () => {
    const src = files({ html: "<h1>a</h1>", js: 'document.body.innerHTML = "<h1>a</h1>"; const s = { a: 1; };' });
    expect(injectSlip(src, mistakeSeed("literal", "x", 1), null).files.js).toBe(src.js);
  });

  it("直していなければ何もしない。直したら fixed になり、そのあとは入れない", () => {
    const first = injectSlip(SLIPPY, mistakeSeed("literal", "x", 1), null);
    const memory = first.memory!;
    // 直していない（ほかを書きかえても、変えた行が残っている）
    const edited = { ...first.files, html: first.files.html + "\n<p>足した</p>" };
    for (let n = 1; n <= 10; n++) {
      expect(injectSlip(edited, mistakeSeed("literal", "x", n), memory)).toEqual({ files: edited, injected: null, memory });
    }
    // 直した
    const fixed = injectSlip(SLIPPY, mistakeSeed("literal", "x", 2), memory);
    expect(fixed).toEqual({ files: SLIPPY, injected: null, memory: { ...memory, fixed: true } });
    // そのあとは、どの種でも入れない
    for (let n = 1; n <= 10; n++) {
      expect(injectSlip(SLIPPY, mistakeSeed("literal", "x", n), fixed.memory)).toEqual({
        files: SLIPPY,
        injected: null,
        memory: fixed.memory,
      });
    }
  });

  it("本物の課題: starter そのままには入れない。模範解答に入れても、starter と同じ行は変わらない", () => {
    for (const a of loadAllAssignments()) {
      const starter = files(a.starter);
      for (const persona of ["literal", "skimmer", "ime"]) {
        for (const attempt of [1, 2]) {
          const seed = mistakeSeed(persona, a.id, attempt);
          expect(injectSlip(starter, seed, null, starter).injected, a.id).toBeNull();
          const fx = readSolution(a.id);
          if (!fx) continue;
          const sol = files({ html: fx.html, css: fx.css, js: fx.js });
          const r = injectSlip(sol, seed, null, starter);
          for (const key of ["html", "css", "js"] as const) {
            const starterLines = new Set(starter[key].split("\n"));
            const after = r.files[key].split("\n");
            sol[key].split("\n").forEach((line, i) => {
              if (starterLines.has(line)) expect(after[i], `${a.id} ${key}:${i + 1}`).toBe(line);
            });
          }
        }
      }
    }
  });

  it("ime の場所の名前は、うっかりの名前とまちがえない", () => {
    const r = injectImeMistakes(files({ html: MANY }), mistakeSeed(IME_PERSONA, "x", 1), empty);
    expect(r.injected.length).toBeGreaterThan(0);
    expect(r.injected.some((m) => isSlipKey(m.key))).toBe(false);
  });
});

// ime の CSS: css の半角の : と ; を1つ、全角にする

const IME_CSS = "h1 { color: red; margin: 0; }\np { padding: 4px; border: 0; }\n";
const withCss = (css: string) => files({ css });
/** その課題 id で ime の CSS が入る（入らない）ものを、課題の名前の候補から探す */
const ids = Array.from({ length: 60 }, (_, i) => `a${i}`);
const hit = ids.find((id) => injectImeCss(withCss(IME_CSS), IME_PERSONA, id, 1, empty).injected.length === 1)!;
const miss = ids.find((id) => injectImeCss(withCss(IME_CSS), IME_PERSONA, id, 1, empty).injected.length === 0)!;

describe("injectImeCss", () => {
  it("ime の CSS: 当たりの課題で、css の : か ; を1つ全角にし、名前は css:ime-css#n", () => {
    expect(IME_CSS_KIND).toBe("ime-css");
    expect(hit).toBeDefined();
    const r = injectImeCss(withCss(IME_CSS), IME_PERSONA, hit, 1, empty);
    expect(r.injected).toHaveLength(1);
    const [m] = r.injected;
    expect(m.file).toBe("css");
    expect(m.key).toMatch(/^css:ime-css#[0-9]+$/);
    expect([":", ";"]).toContain(m.from);
    expect(m.to).toBe(m.from === ":" ? "：" : "；");
    // 数えるのは、css の中の : ； ; ： を前から数えた番号（半角・全角を問わない）
    const n = Number(m.key.split("#")[1]);
    const marks = Array.from(IME_CSS).filter((c) => ":：;；".includes(c));
    expect(marks[n]).toBe(m.from);
    expect(r.files.css.split("\n")[m.line - 1]).not.toBe(IME_CSS.split("\n")[m.line - 1]);
    // 変わるのは1文字だけ
    const before = Array.from(IME_CSS);
    expect(Array.from(r.files.css).filter((c, i) => c !== before[i])).toEqual([m.to]);
    expect(r.files.html).toBe("");
    expect(r.files.js).toBe("");
    expect(r.fixed).toEqual([]);
    // 同じ種なら同じ結果
    expect(injectImeCss(withCss(IME_CSS), IME_PERSONA, hit, 1, empty)).toEqual(r);
  });

  it("ime の CSS: 当たるかは課題で決まり、提出の回数では変わらない", () => {
    expect(injectImeCss(withCss(IME_CSS), IME_PERSONA, hit, 2, empty).injected).toHaveLength(1);
    expect(injectImeCss(withCss(IME_CSS), IME_PERSONA, miss, 2, empty).injected).toEqual([]);
  });

  it("ime の CSS: 当たらない課題、3回目の提出、starter と同じ行、すでに入れた課題（直していない）には入れない", () => {
    expect(injectImeCss(withCss(IME_CSS), IME_PERSONA, miss, 1, empty)).toEqual({ files: withCss(IME_CSS), injected: [], fixed: [] });
    expect(MISTAKE_ATTEMPTS).toBe(2);
    expect(injectImeCss(withCss(IME_CSS), IME_PERSONA, hit, MISTAKE_ATTEMPTS + 1, empty).injected).toEqual([]);
    // 全部の行が starter と同じなら、入れる場所が無い
    expect(injectImeCss(withCss(IME_CSS), IME_PERSONA, hit, 1, empty, withCss(IME_CSS)).injected).toEqual([]);
    // 片方の行だけが starter なら、もう片方に入れる
    const half = injectImeCss(withCss(IME_CSS), IME_PERSONA, hit, 1, empty, withCss("h1 { color: red; margin: 0; }")).injected;
    expect(half).toHaveLength(1);
    expect(half[0].line).toBe(2);
    // すでに入れた課題（半角のまま）には、もう入れない。fixed にもしない（全角のままなら、直していない）
    const first = injectImeCss(withCss(IME_CSS), IME_PERSONA, hit, 1, empty);
    const memory = { injected: first.injected.map((m) => m.key), fixed: [] };
    const again = injectImeCss(first.files, IME_PERSONA, hit, 2, memory);
    expect(again.injected).toEqual([]);
    expect(again.fixed).toEqual([]);
    expect(again.files).toEqual(first.files);
    // css が無ければ何も入れない
    expect(injectImeCss(files({}), IME_PERSONA, hit, 1, empty).injected).toEqual([]);
  });

  it("ime の CSS: 入れた場所が半角に戻っていれば fixed にし、もう入れない", () => {
    const first = injectImeCss(withCss(IME_CSS), IME_PERSONA, hit, 1, empty);
    const memory = { injected: first.injected.map((m) => m.key), fixed: [] };
    const fixedNow = injectImeCss(withCss(IME_CSS), IME_PERSONA, hit, 2, memory);
    expect(fixedNow.fixed).toEqual(first.injected.map((m) => m.key));
    expect(fixedNow.injected).toEqual([]);
    expect(fixedNow.files).toEqual(withCss(IME_CSS));
    // 直した場所は、二度目には fixed に足さない
    const done = { injected: memory.injected, fixed: fixedNow.fixed };
    expect(injectImeCss(withCss(IME_CSS), IME_PERSONA, hit, 2, done)).toEqual({ files: withCss(IME_CSS), injected: [], fixed: [] });
  });

  it("ime の CSS の名前は isSlipKey が false", () => {
    expect(isSlipKey("css:ime-css#0")).toBe(false);
    const r = injectImeCss(withCss(IME_CSS), IME_PERSONA, hit, 1, empty);
    expect(isSlipKey(r.injected[0].key)).toBe(false);
  });
});

describe("undoInjections", () => {
  it("undoInjections は、うっかりは行を、全角は文字を戻す", () => {
    expect(
      undoInjections("p { color: red\n}\n", "css", [
        { file: "css", line: 1, key: "css:css-drop-semicolon#0", from: "p { color: red; }", to: "p { color: red" },
      ]),
    ).toBe("p { color: red; }\n}\n");
    expect(undoInjections("p { color： red; }\n", "css", [{ file: "css", line: 1, key: "css:ime-css#0", from: ":", to: "：" }])).toBe(
      "p { color: red; }\n",
    );
  });

  it("別のファイルの入れたまちがいは戻さない。全角は、入れた印（n 番目）だけを戻す", () => {
    const text = "a：b；c：d";
    const m = (key: string, from: string, to: string): InjectedMistake => ({ file: "css", line: 1, key, from, to });
    expect(undoInjections(text, "css", [{ ...m("html:x#0", "(", "（"), file: "html" }])).toBe(text);
    expect(undoInjections(text, "css", [m("css:ime-css#0", ":", "：")])).toBe("a:b；c：d");
    expect(undoInjections(text, "css", [m("css:ime-css#2", ":", "：")])).toBe("a：b；c:d");
  });

  it("入れた印の位置にあるのが to でなければ（ずれた、直した）、戻さない", () => {
    const m = (key: string, from: string, to: string): InjectedMistake => ({ file: "css", line: 1, key, from, to });
    expect(undoInjections("a:b；c", "css", [m("css:ime-css#0", ":", "：")])).toBe("a:b；c");
    expect(undoInjections("a；b", "css", [m("css:ime-css#0", ":", "：")])).toBe("a；b");
  });

  it("ime の全角（日本語のあとの記号）は、n 番目の印だけを戻す", () => {
    const m: InjectedMistake = { file: "html", line: 1, key: "html:あ(#1", from: "(", to: "（" };
    expect(undoInjections("あ（い あ（う あ(え", "html", [m])).toBe("あ（い あ(う あ(え");
    expect(undoInjections("あ（い え（う", "html", [m])).toBe("あ（い え（う");
  });

  it("うっかりで消した、}だけの行（to が空）は、行の位置で戻す", () => {
    const css = "h1 {\n  color: red;\n}\np { margin: 0; }";
    let found = null as ReturnType<typeof injectSlip>["injected"];
    let broken = "";
    for (let i = 0; i < 80 && found?.to !== ""; i++) {
      const r = injectSlip(files({ css }), `seed${i}`, null);
      found = r.injected;
      broken = r.files.css;
    }
    expect(found?.key).toBe("css:css-drop-brace#0");
    expect(found?.to).toBe("");
    expect(broken).not.toBe(css);
    expect(undoInjections(broken, "css", [found!])).toBe(css);
    // 行の位置の行が空でなければ、戻さない
    expect(undoInjections("a\nb\n", "css", [{ ...found!, line: 1 }])).toBe("a\nb\n");
  });

  it("うっかりと全角を両方入れたときは、あとに入れた方から戻す", () => {
    const injected: InjectedMistake[] = [
      { file: "css", line: 1, key: "css:ime-css#0", from: ":", to: "：" },
      { file: "css", line: 1, key: "css:css-drop-semicolon#0", from: "p { color： red; }", to: "p { color： red }" },
    ];
    expect(undoInjections("p { color： red }\n", "css", injected)).toBe("p { color: red; }\n");
  });
});

// sim run からの使われ方（submit では入れない）

const FIXTURE_ROOT = fileURLToPath(new URL("./fixtures", import.meta.url));
const content = loadSimContent(FIXTURE_ROOT);
const ID = "fx-01-heading";
const HTML = Array.from({ length: 12 }, (_, i) => `<h1>見出し${i}</h1>\n<p>こんにちは (${i}) です</p>`).join("\n");
const CSS = "/* 色: 赤 */\nh1 { color: red; }";
const JS = 'console.log("ねこ");';

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function setup(persona: string | null) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sim-inject-"));
  tmpDirs.push(root);
  const work = path.join(root, "work");
  const dir = path.join(work, ID);
  fs.mkdirSync(dir, { recursive: true });
  const write = (f: { html: string; css: string; js: string }) => {
    for (const k of ["html", "css", "js"] as const) fs.writeFileSync(path.join(dir, k), f[k]);
  };
  write({ html: HTML, css: CSS, js: JS });
  fs.writeFileSync(path.join(dir, "reflection.txt"), "考察: です。");
  const seen: { html: string; css: string; js: string }[] = [];
  const run: SimRun = async (f) => {
    seen.push({ html: f.html, css: f.css, js: f.js });
    return { ...EMPTY_RUN_RESULT };
  };
  const deps: SimDeps = {
    content,
    stateDir: path.join(root, "sim-runs", "r", persona ?? "manual"),
    callerCwd: work,
    workDir: work,
    persona,
    now: () => new Date("2026-12-04T03:00:00Z"),
    withRunner: (fn) => fn(run),
  };
  const read = () => ({
    html: fs.readFileSync(path.join(dir, "html"), "utf8"),
    css: fs.readFileSync(path.join(dir, "css"), "utf8"),
    js: fs.readFileSync(path.join(dir, "js"), "utf8"),
    reflection: fs.readFileSync(path.join(dir, "reflection.txt"), "utf8"),
  });
  const commands = () =>
    readJsonl<{ argv: string[]; exitCode: number; injected?: InjectedMistake[] }>(
      path.join(deps.stateDir, "commands.jsonl"),
    );
  const sim = (...argv: string[]) => runCommand(argv, deps);
  /** sim submit。いちばん新しい sim run の合言葉を付ける（run をしていなければ付けない） */
  const submit = () => {
    const pass = readState(deps.stateDir).passes.submit[ID]?.value;
    return sim("submit", ID, ID, ...(pass ? [pass] : []));
  };
  return { deps, dir, seen, read, write, commands, sim, submit };
}

describe("sim run・submit（ime。入れるのは run だけ）", () => {
  it("run の前にファイルを変えて書き戻し、変えた中身で動かし、commands.jsonl に残す", async () => {
    const h = setup(IME_PERSONA);
    const r = await h.sim("run", ID, ID);
    expect(r.exitCode).toBe(0);
    const now = h.read();
    expect(now.html).not.toBe(HTML);
    expect(now.reflection).toBe("考察: です。");
    expect(h.seen[0]).toEqual({ html: now.html, css: now.css, js: now.js });
    const [rec] = h.commands();
    const ime = rec.injected!.filter((m) => !isSlipKey(m.key));
    expect(ime.length).toBeGreaterThan(0);
    expect(ime.every((m) => m.to === IME_TARGETS[m.from])).toBe(true);
    expect(readState(h.deps.stateDir).imeMistakes[ID].injected).toEqual(ime.map((m) => m.key));
  });

  it("run のあとの submit は断られず、何も足さない（関所で行き止まりにならない）", async () => {
    const h = setup(IME_PERSONA);
    await h.sim("run", ID, ID);
    const afterRun = h.read();
    const s = await h.submit();
    expect(s.exitCode).toBe(0);
    expect(h.read()).toEqual(afterRun);
    expect(h.commands()[1].injected).toBeUndefined();
  });

  it("submit ではまちがいを入れない。run をせずに submit すると、ファイルはそのままで関所の文を出す", async () => {
    const h = setup(IME_PERSONA);
    const before = h.read();
    const s = await h.submit();
    expect(s.exitCode).toBe(1);
    expect(s.output).toContain(`sim run ${ID} ${ID}`);
    expect(h.read()).toEqual(before);
    expect(h.commands()[0].injected).toBeUndefined();
    expect(readState(h.deps.stateDir).imeMistakes).toEqual({});
    expect((await h.sim("run", ID, ID)).exitCode).toBe(0);
    expect((await h.submit()).exitCode).toBe(0);
  });

  it("採点されたあと、考察だけを書きかえて出し直しても断られない（種が変わっても submit では入れない）", async () => {
    const h = setup(IME_PERSONA);
    await h.sim("run", ID, ID);
    expect((await h.submit()).exitCode).toBe(0);
    const afterFirst = h.read();
    fs.writeFileSync(path.join(h.dir, "reflection.txt"), "考察: 書きなおしました。");
    const again = await h.submit();
    expect(again.exitCode).toBe(0);
    expect(h.read()).toEqual({ ...afterFirst, reflection: "考察: 書きなおしました。" });
    expect(h.commands().filter((c) => c.argv[0] === "submit").every((c) => c.injected === undefined)).toBe(true);
  });

  it("run は、課題の最初のコード（starter）と同じ行には入れない", async () => {
    const h = setup(IME_PERSONA);
    const starter = "<h1>ごはん</h1>\n<p>カレーです。</p>";
    const a = h.deps.content.assignments.find((x) => x.id === ID)!;
    h.deps.content = {
      ...h.deps.content,
      assignments: h.deps.content.assignments.map((x) => (x === a ? { ...a, starter: { ...a.starter, html: starter } } : x)),
    };
    h.write({ html: `${starter}\n${HTML}`, css: CSS, js: JS });
    await h.sim("run", ID, ID);
    expect(h.read().html.startsWith(`${starter}\n`)).toBe(true);
    expect(h.read().html).not.toBe(`${starter}\n${HTML}`);
  });

  it("学習者が直した場所は、次の提出の回でも戻らない", async () => {
    const h = setup(IME_PERSONA);
    await h.sim("run", ID, ID);
    const first = h.commands()[0].injected!.filter((m) => !isSlipKey(m.key));
    await h.submit();
    // 学習者が全部半角に直す
    h.write({ html: HTML, css: CSS, js: JS });
    await h.sim("run", ID, ID);
    const state = readState(h.deps.stateDir).imeMistakes[ID];
    expect([...state.fixed].sort()).toEqual(first.map((m) => m.key).sort());
    const second = (h.commands()[2].injected ?? []).filter((m) => !isSlipKey(m.key));
    const fixed = new Set(state.fixed);
    expect(second.filter((m) => fixed.has(m.key))).toEqual([]);
    expect((await h.submit()).exitCode).toBe(0);
  });

  it("同じ課題の3回目の提出からは、何も変えない", async () => {
    const h = setup(IME_PERSONA);
    for (let i = 0; i < 2; i++) {
      h.write({ html: HTML, css: CSS, js: JS });
      await h.sim("run", ID, ID);
      expect((await h.submit()).exitCode).toBe(0);
    }
    h.write({ html: HTML, css: CSS, js: JS });
    await h.sim("run", ID, ID);
    expect(h.read().html).toBe(HTML);
    expect((await h.submit()).exitCode).toBe(0);
    expect(h.read().html).toBe(HTML);
    expect(h.commands().slice(-2).map((c) => c.injected)).toEqual([undefined, undefined]);
  });

  it("SIM_PERSONA なしでは、ファイルを1バイトも変えず、state にも何も書かない", async () => {
    const h = setup(null);
    const before = h.read();
    await h.sim("run", ID, ID);
    await h.submit();
    expect(h.read()).toEqual(before);
    expect(h.seen.every((f) => f.html === HTML && f.css === CSS && f.js === JS)).toBe(true);
    expect(h.commands().every((c) => c.injected === undefined)).toBe(true);
    const state = readState(h.deps.stateDir);
    expect(state.imeMistakes).toEqual({});
    expect(state.slips).toEqual({});
  });

  for (const persona of ["skimmer", "literal"]) {
    it(`ime 以外（${persona}）では、全角は入れず、うっかりだけを1つ入れる`, async () => {
      const h = setup(persona);
      await h.sim("run", ID, ID);
      const [rec] = h.commands();
      expect(rec.injected).toHaveLength(1);
      expect(isSlipKey(rec.injected![0].key)).toBe(true);
      // 変わったのは、入れたうっかりのファイルだけ
      const original: Record<string, string> = { html: HTML, css: CSS, js: JS };
      for (const f of ["html", "css", "js"] as const) {
        if (f === rec.injected![0].file) expect(h.read()[f]).not.toBe(original[f]);
        else expect(h.read()[f]).toBe(original[f]);
      }
      expect([...h.read().html, ...h.read().css].some((c) => Object.values(IME_TARGETS).includes(c) && c !== "\u3000")).toBe(
        false,
      );
      expect(readState(h.deps.stateDir).imeMistakes).toEqual({});
      expect((await h.submit()).exitCode).toBe(0);
    });
  }
});

describe("writeKeepingMtime", () => {
  // Claude Code は「読んだ時より新しい」ファイルを、変わったと学習者に知らせる（入れたまちがいが漏れる）。
  // Date で戻すと、整数ミリ秒で元より新しくなることがあった（r5 の監督の測定で 50/200）。
  it("書いたあとの mtime は、整数ミリ秒で書く前と同じ（300 回）", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sim-mtime-"));
    const file = path.join(dir, "html");
    try {
      for (let i = 0; i < 300; i++) {
        fs.writeFileSync(file, `<h1>${i}</h1>`);
        const before = fs.statSync(file);
        writeKeepingMtime(file, `<h1>${i}<h1>`);
        const after = fs.statSync(file);
        expect(fs.readFileSync(file, "utf8")).toBe(`<h1>${i}<h1>`);
        expect(Math.floor(after.mtimeMs), `${i}: ${before.mtimeMs} → ${after.mtimeMs}`).toBe(Math.floor(before.mtimeMs));
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
