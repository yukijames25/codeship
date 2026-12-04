import { describe, expect, test, vi } from "vitest";
import { LOOP_GUARD_FN } from "@/lib/runner/instrument";
import { buildSrcdoc, EMPTY_RUN_RESULT, RUN_RESULT_MESSAGE, STORAGE_MESSAGE } from "@/lib/runner/srcdoc";
import { LOOP_MAX_ITERATIONS, LOOP_MAX_MS } from "@/config/limits";

const files = (p: Partial<{ html: string; css: string; js: string }> = {}) => ({
  html: "",
  css: "",
  js: "",
  ...p,
});

describe("buildSrcdoc", () => {
  test("runId・メッセージ種別・ガード関数の定義を含む", () => {
    const doc = buildSrcdoc(files(), "run-abc-123");
    expect(doc).toContain(JSON.stringify("run-abc-123"));
    expect(doc).toContain(JSON.stringify(RUN_RESULT_MESSAGE));
    expect(doc).toContain(JSON.stringify(LOOP_GUARD_FN));
    expect(doc).toContain("Object.defineProperty(window");
    expect(doc).toContain(String(LOOP_MAX_ITERATIONS));
    expect(doc).toContain(String(LOOP_MAX_MS));
    expect(doc).toContain("CODESHIP_LOOP_LIMIT");
  });

  test("並び: 収集スクリプト → HTML → style → 学習者 script", () => {
    const doc = buildSrcdoc(
      files({ html: "<p id=marker-html>x</p>", css: "p{color:red}", js: "var markerJs = 1;" }),
      "r1",
    );
    const iCollect = doc.indexOf(RUN_RESULT_MESSAGE);
    const iHtml = doc.indexOf("marker-html");
    const iCss = doc.indexOf("p{color:red}");
    const iJs = doc.indexOf("markerJs");
    expect(iCollect).toBeGreaterThanOrEqual(0);
    expect(iCollect).toBeLessThan(iHtml);
    expect(iHtml).toBeLessThan(iCss);
    expect(iCss).toBeLessThan(iJs);
  });

  test("JS のループにガードが差し込まれる", () => {
    const doc = buildSrcdoc(files({ js: "while(true){}" }), "r1");
    expect(doc).toContain(`${LOOP_GUARD_FN}(0)`);
  });

  test("HTML 内の <script> と on* 属性にも、JS の続きの番号でガードが入る", () => {
    const doc = buildSrcdoc(
      files({
        html: '<button onclick="while(true){}">b</button><script>for(;;){}</script>',
        js: "while(a){} while(b){}",
      }),
      "r1",
    );
    expect(doc).toContain(`onclick="while(true){${LOOP_GUARD_FN}(2);}"`);
    expect(doc).toContain(`<script>for(;;){${LOOP_GUARD_FN}(3);}</script>`);
    expect(doc).toContain(`while(a){${LOOP_GUARD_FN}(0);} while(b){${LOOP_GUARD_FN}(1);}`);
  });

  test("HTML のガード差し込みが例外を投げても元の HTML で組み立てる", async () => {
    vi.resetModules();
    vi.doMock("@/lib/runner/instrument-html", () => ({
      instrumentHtml: () => {
        throw new Error("boom");
      },
    }));
    const mod = await import("@/lib/runner/srcdoc");
    const doc = mod.buildSrcdoc(files({ html: "<p id=orig>for(;;){}</p>" }), "r1");
    expect(doc).toContain("<p id=orig>for(;;){}</p>");
    vi.doUnmock("@/lib/runner/instrument-html");
    vi.resetModules();
  });

  test("構文エラーの JS はそのまま（JSON 文字列として）入る", () => {
    const doc = buildSrcdoc(files({ js: "for(" }), "r1");
    expect(doc).toContain('__codeshipRunLearner("for(");');
  });

  test("JS は < をエスケープした JSON 文字列として埋め込み、閉じタグが割り込まない", () => {
    const js = 'var s = "</script><script>alert(1)</script>";';
    const doc = buildSrcdoc(files({ js }), "r1");
    expect(doc).not.toContain("</script><script>alert(1)");
    expect(doc).toContain("\\u003c/script>\\u003cscript>alert(1)\\u003c/script>");
  });

  test("JS 中の <!-- も HTML の字句解析に触れない", () => {
    const doc = buildSrcdoc(files({ js: 'var s = "<!--<script>";' }), "r1");
    expect(doc).not.toContain("<!--");
    expect(doc).toContain("\\u003c!--\\u003cscript>");
  });

  test("大文字の </SCRIPT> も割り込まない", () => {
    const doc = buildSrcdoc(files({ js: 'var s = "</SCRIPT>";' }), "r1");
    expect(doc).not.toContain('"</SCRIPT>"');
  });

  test("CSS 中の </style> は <\\/style> に置き換わる", () => {
    const doc = buildSrcdoc(files({ css: "p{}</style><script>alert(1)</script>" }), "r1");
    expect(doc).toContain("p{}<\\/style><script>alert(1)</script></style>");
  });

  test("runId に引用符があっても収集スクリプトを壊さない", () => {
    const doc = buildSrcdoc(files(), '"</script>');
    expect(doc).not.toContain('"</script>"');
  });
});

describe("buildSrcdoc: localStorage の最初の中身", () => {
  test("STORAGE_MESSAGE の文字列", () => {
    expect(STORAGE_MESSAGE).toBe("codeship:storage");
    expect(buildSrcdoc(files(), "r1")).toContain(JSON.stringify(STORAGE_MESSAGE));
  });

  test("中身の閉じタグが割り込まない（< は \\u003c）", () => {
    const doc = buildSrcdoc(files(), "r", null, { k: "</script><script>x()</script>" });
    expect(doc).not.toContain("</script><script>x()");
    expect(doc).toContain("\\u003c/script>\\u003cscript>x()\\u003c/script>");
  });

  test("中身はキーと値の組の並びとして入る（キー __proto__ も残る）", () => {
    const storage = JSON.parse('{"__proto__": "p", "a": "1"}') as Record<string, string>;
    const doc = buildSrcdoc(files(), "r", null, storage);
    expect(doc).toContain('[["__proto__","p"],["a","1"]]');
    expect(buildSrcdoc(files(), "r")).toContain("var INITIAL_STORAGE = [];");
  });
});

describe("EMPTY_RUN_RESULT", () => {
  test("空の結果", () => {
    expect(EMPTY_RUN_RESULT).toEqual({ logs: [], errors: [], bodyText: "", timedOut: false });
  });
});

describe("buildSrcdoc: DOM の事実を集める probes", () => {
  test("probes が無ければ probe の JSON は入らず、CSS の style に data-codeship-css が付く", () => {
    const doc = buildSrcdoc(files({ css: "p{color:red}" }), "r1");
    expect(doc).toContain("var PROBES = null;");
    expect(doc).not.toContain('"selectors"');
    expect(doc).toContain("<style data-codeship-css>p{color:red}</style>");
    expect(buildSrcdoc(files(), "r1", null)).toContain("var PROBES = null;");
  });

  test("probes の JSON が収集スクリプトに入り、< はエスケープされる", () => {
    const probes = {
      selectors: ["h1", "a</script><b>"],
      css: [{ selector: null, property: "color" }],
    };
    const doc = buildSrcdoc(files({ html: "<p id=marker-html>x</p>" }), "r1", probes);
    const json = JSON.stringify(probes).replace(/</g, "\\u003c");
    expect(doc).toContain(`var PROBES = ${json};`);
    expect(doc).not.toContain("a</script><b>");
    expect(doc.indexOf(json)).toBeLessThan(doc.indexOf("marker-html"));
  });
});
