import { LOOP_MAX_ITERATIONS, LOOP_MAX_MS } from "@/config/limits";
import { instrumentLoops, LOOP_GUARD_FN } from "@/lib/runner/instrument";

export const RUN_RESULT_MESSAGE = "codeship:run-result";

export interface RunResult {
  /** console.log / info の各呼び出しを1行（引数を空白で連結。オブジェクトは JSON） */
  logs: string[];
  /** 例外・console.error。ループ上限は "CODESHIP_LOOP_LIMIT" */
  errors: string[];
  /** load から 300ms 後の document.body.innerText */
  bodyText: string;
  /** 親が RUN_TIMEOUT_MS 以内に結果を受け取れなかった */
  timedOut: boolean;
}

export const EMPTY_RUN_RESULT: RunResult = Object.freeze({
  logs: [],
  errors: [],
  bodyText: "",
  timedOut: false,
}) as RunResult;

/** ループ上限に達したときのエラー文字列 */
export const LOOP_LIMIT_ERROR = "CODESHIP_LOOP_LIMIT";

/** postMessage が大きくなりすぎないための上限（超えた分は黙って切り捨てる） */
const MAX_ENTRIES = 200;
const MAX_ENTRY_CHARS = 1000;
const MAX_BODY_CHARS = 20000;
/** 学習者スクリプトの開始を知らせるためのガード呼び出しの番号 */
const START_MARK = -1;
/** 学習者スクリプトの1行目が srcdoc の何行目かを後から埋めるための目印（改行を含まない） */
const LINE_OFFSET_PLACEHOLDER = "__CODESHIP_LINE_OFFSET__";

/** `<script>` の中に安全に埋め込める JSON 値 */
function jsonForScript(v: unknown): string {
  return JSON.stringify(v).replace(/</g, "\\u003c");
}

/** `</tag` を `<\/tag` に置き換えて、要素の途中で閉じられないようにする */
function escapeClosingTag(text: string, tag: "script" | "style"): string {
  return text.replace(new RegExp(`</(${tag})`, "gi"), "<\\/$1");
}

/** 結果を集めるスクリプト（iframe の中で最初に動く）。 */
function collectorScript(runId: string): string {
  return `(function () {
  "use strict";
  var RUN_ID = ${jsonForScript(runId)};
  var TYPE = ${jsonForScript(RUN_RESULT_MESSAGE)};
  var GUARD = ${jsonForScript(LOOP_GUARD_FN)};
  var LIMIT = ${jsonForScript(LOOP_LIMIT_ERROR)};
  var MAX_ITERATIONS = ${LOOP_MAX_ITERATIONS};
  var MAX_MS = ${LOOP_MAX_MS};
  var MAX_ENTRIES = ${MAX_ENTRIES};
  var MAX_ENTRY_CHARS = ${MAX_ENTRY_CHARS};
  var MAX_BODY_CHARS = ${MAX_BODY_CHARS};
  var START_MARK = ${START_MARK};
  var LINE_OFFSET = ${LINE_OFFSET_PLACEHOLDER};
  var logs = [];
  var errors = [];
  var now = function () { return performance.now(); };
  var post = parent.postMessage.bind(parent);

  function clip(s, max) { return s.length > max ? s.slice(0, max) : s; }
  function push(list, s) { if (list.length < MAX_ENTRIES) list.push(clip(String(s), MAX_ENTRY_CHARS)); }
  function isError(v) {
    return v !== null && typeof v === "object" && typeof v.name === "string" && typeof v.message === "string";
  }
  function fmt(v) {
    if (typeof v === "string") return v;
    if (isError(v)) return v.name + ": " + v.message;
    try { var j = JSON.stringify(v); if (j !== undefined) return j; } catch (e) {}
    try { return String(v); } catch (e) { return Object.prototype.toString.call(v); }
  }
  function join(args) {
    var out = [];
    for (var i = 0; i < args.length; i++) out.push(fmt(args[i]));
    return out.join(" ");
  }

  console.log = function () { push(logs, join(arguments)); };
  console.info = function () { push(logs, join(arguments)); };
  console.error = function () { push(errors, join(arguments)); };

  // ループガード: ループごとの反復回数と、学習者スクリプト開始からの経過時間を見る。
  // 一度止めたら以後の呼び出しはすべて止める（try/catch で外側のループを続けさせない）。
  var counts = Object.create(null);
  var startedAt = null;
  var tripped = false;
  function trip() {
    if (!tripped) { tripped = true; push(errors, LIMIT); }
    throw new Error(LIMIT);
  }
  function guard(n) {
    if (tripped) trip();
    if (n === START_MARK) { if (startedAt === null) startedAt = now(); return; }
    if (startedAt === null) startedAt = now();
    var c = (counts[n] || 0) + 1;
    counts[n] = c;
    if (c > MAX_ITERATIONS || now() - startedAt > MAX_MS) trip();
  }
  Object.defineProperty(window, GUARD, { value: guard, writable: false, configurable: false });

  // 学習者のスクリプトは別オリジン扱いで Cookie を読めない（読むと例外になる）ので、空の Cookie に見せる。
  try {
    Object.defineProperty(document, "cookie", {
      get: function () { return ""; },
      set: function () {},
      configurable: true,
    });
  } catch (e) {}

  window.addEventListener("error", function (e) {
    var err = e.error;
    if (isError(err) && err.message === LIMIT) return;
    var text = isError(err) ? err.name + ": " + err.message : String(e.message || "Error");
    if (isError(err) && err.name === "SyntaxError" && e.lineno) {
      var line = e.lineno - LINE_OFFSET;
      if (line >= 1) text += " (" + line + "行目)";
    }
    push(errors, text);
  });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e.reason;
    if (isError(r) && r.message === LIMIT) return;
    push(errors, fmt(r));
  });

  var sent = false;
  function send() {
    if (sent) return;
    sent = true;
    var body = "";
    try { body = document.body ? String(document.body.innerText) : ""; } catch (e) {}
    post({ type: TYPE, runId: RUN_ID, logs: logs, errors: errors, bodyText: clip(body, MAX_BODY_CHARS) }, "*");
  }
  window.addEventListener("load", function () { setTimeout(send, 300); });

  // runId を学習者のコードから読めないように、このスクリプト要素を取り除く。
  var self = document.currentScript;
  if (self && self.parentNode) self.parentNode.removeChild(self);
})();`;
}

/**
 * iframe の srcdoc を組み立てる。並び:
 * ①結果を集めるスクリプト ②学習者の HTML ③`<style>`（CSS） ④`<script>`（ガード入りの JS）
 */
export function buildSrcdoc(
  files: { html: string; css: string; js: string },
  runId: string,
): string {
  const instrumented = instrumentLoops(files.js);
  // 差し込みに失敗したら元の JS をそのまま入れ、ブラウザ自身の構文エラーを拾わせる。
  const js = instrumented.ok ? instrumented.code : files.js;

  const head =
    `<!doctype html><html><head><meta charset="utf-8">` +
    `<script>${collectorScript(runId)}</script></head><body>` +
    `${files.html}\n` +
    `<style>${escapeClosingTag(files.css, "style")}</style>` +
    `<script>${LOOP_GUARD_FN}(${START_MARK});</script>` +
    `<script>`;
  const lineOffset = head.split("\n").length - 1;
  return (
    head.replace(LINE_OFFSET_PLACEHOLDER, String(lineOffset)) +
    `${escapeClosingTag(js, "script")}</script></body></html>`
  );
}
