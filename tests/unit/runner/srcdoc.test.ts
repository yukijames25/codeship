import { describe, expect, test } from "vitest";
import { LOOP_GUARD_FN } from "@/lib/runner/instrument";
import { buildSrcdoc, EMPTY_RUN_RESULT, RUN_RESULT_MESSAGE } from "@/lib/runner/srcdoc";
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

  test("構文エラーの JS はそのまま入る", () => {
    const doc = buildSrcdoc(files({ js: "for(" }), "r1");
    expect(doc).toMatch(/<script>for\(<\/script>/);
  });

  test("JS 中の </script> は <\\/script> に置き換わる", () => {
    const js = 'var s = "</script><script>alert(1)</script>";';
    const doc = buildSrcdoc(files({ js }), "r1");
    expect(doc).not.toContain("</script><script>alert(1)");
    expect(doc).toContain('"<\\/script><script>alert(1)<\\/script>"');
  });

  test("CSS 中の </style> は <\\/style> に置き換わる", () => {
    const doc = buildSrcdoc(files({ css: "p{}</style><script>alert(1)</script>" }), "r1");
    expect(doc).toContain("p{}<\\/style><script>alert(1)</script></style>");
  });

  test("閉じタグの置き換えは大文字小文字を区別しない", () => {
    const doc = buildSrcdoc(files({ js: 'var s = "</SCRIPT>";' }), "r1");
    expect(doc).toContain('"<\\/SCRIPT>"');
  });

  test("runId に引用符があっても収集スクリプトを壊さない", () => {
    const doc = buildSrcdoc(files(), '"</script>');
    expect(doc).not.toContain('"</script>"');
  });
});

describe("EMPTY_RUN_RESULT", () => {
  test("空の結果", () => {
    expect(EMPTY_RUN_RESULT).toEqual({ logs: [], errors: [], bodyText: "", timedOut: false });
  });
});
