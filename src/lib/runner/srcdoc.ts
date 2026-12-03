import { LOOP_MAX_ITERATIONS, LOOP_MAX_MS } from "@/config/limits";
import { instrumentHtml } from "@/lib/runner/instrument-html";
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
/** 学習者の JS を動かす関数（srcdoc の中だけで使う） */
const RUN_LEARNER_FN = "__codeshipRunLearner";

/** `<script>` の中に安全に埋め込める JSON 値（`<` をすべて \u003c にするので HTML の字句解析に影響しない） */
function jsonForScript(v: unknown): string {
  return JSON.stringify(v).replace(/</g, "\\u003c");
}

/** `</style` を `<\/style` に置き換えて、要素の途中で閉じられないようにする */
function escapeClosingStyle(text: string): string {
  return text.replace(/<\/(style)/gi, "<\\/$1");
}

/** 結果を集めるスクリプト（iframe の中で最初に動く）。 */
function collectorScript(runId: string): string {
  return `(function () {
  "use strict";
  var RUN_ID = ${jsonForScript(runId)};
  var TYPE = ${jsonForScript(RUN_RESULT_MESSAGE)};
  var GUARD = ${jsonForScript(LOOP_GUARD_FN)};
  var RUN_LEARNER = ${jsonForScript(RUN_LEARNER_FN)};
  var LIMIT = ${jsonForScript(LOOP_LIMIT_ERROR)};
  var MAX_ITERATIONS = ${LOOP_MAX_ITERATIONS};
  var MAX_MS = ${LOOP_MAX_MS};
  var MAX_ENTRIES = ${MAX_ENTRIES};
  var MAX_ENTRY_CHARS = ${MAX_ENTRY_CHARS};
  var MAX_BODY_CHARS = ${MAX_BODY_CHARS};
  var START_MARK = ${START_MARK};
  var logs = [];
  var errors = [];
  // 学習者のコードが上書きしても影響を受けないよう、先に取っておく。
  var now = performance.now.bind(performance);
  var schedule = window.setTimeout.bind(window);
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

  // ループガード。上限はタスク（マクロタスク）ごと: タスク内で最初に呼ばれた時刻からの経過時間と、
  // ループごとの反復回数を見る。setTimeout(0) でタスクの終わりに数え直す（無限ループは処理を
  // 手放さないので、その間に数え直しは起きない）。一度止めたらそのタスクの中では止め続ける
  // （try/catch で外側のループを続けさせない）。
  var counts = Object.create(null);
  var startedAt = null;
  var tripped = false;
  var recorded = false;
  function reset() { counts = Object.create(null); startedAt = null; tripped = false; }
  function trip() {
    tripped = true;
    if (!recorded) { recorded = true; push(errors, LIMIT); }
    throw new Error(LIMIT);
  }
  function guard(n) {
    if (startedAt === null) { startedAt = now(); schedule(reset, 0); }
    if (tripped) trip();
    if (n === START_MARK) return;
    var c = (counts[n] || 0) + 1;
    counts[n] = c;
    if (c > MAX_ITERATIONS || now() - startedAt > MAX_MS) trip();
  }
  Object.defineProperty(window, GUARD, { value: guard, writable: false, configurable: false });

  // sandbox（allow-same-origin なし）の文書は不透明なオリジンなので、本来の document.cookie は
  // 読むだけで SecurityError になる。初心者のコードが落ちないよう、この文書だけ空の Cookie に見せる。
  // 親（codeship）の Cookie にはどちらにしても届かない。
  try {
    Object.defineProperty(document, "cookie", {
      get: function () { return ""; },
      set: function () {},
      configurable: true,
    });
  } catch (e) {}

  var inLearnerScript = false;
  window.addEventListener("error", function (e) {
    var err = e.error;
    if (isError(err) && err.message === LIMIT) return;
    var text = isError(err) ? err.name + ": " + err.message : String(e.message || "Error");
    // 学習者の JS は単独の script 要素として差し込むので、行番号はその JS の中の行になる。
    if (inLearnerScript && isError(err) && err.name === "SyntaxError" && e.lineno >= 1) {
      text += " (" + e.lineno + "行目)";
    }
    push(errors, text);
  });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e.reason;
    if (isError(r) && r.message === LIMIT) return;
    push(errors, fmt(r));
  });

  // 学習者の JS を HTML の字句解析に通さず、script 要素の textContent として差し込んで動かす。
  var ran = false;
  function runLearner(code) {
    if (ran) return;
    ran = true;
    var loader = document.currentScript;
    if (loader && loader.parentNode) loader.parentNode.removeChild(loader);
    // HTML 内の <script> が同じタスクでループ上限に達していても、JS 欄のコードは新しい枠で動かす。
    reset();
    try { guard(START_MARK); } catch (e) { return; }
    var script = document.createElement("script");
    script.textContent = String(code);
    inLearnerScript = true;
    try { (document.body || document.documentElement).appendChild(script); }
    finally { inLearnerScript = false; }
  }
  Object.defineProperty(window, RUN_LEARNER, { value: runLearner, writable: false, configurable: false });

  var sent = false;
  function send() {
    if (sent) return;
    sent = true;
    var body = "";
    try { body = document.body ? String(document.body.innerText) : ""; } catch (e) {}
    post({ type: TYPE, runId: RUN_ID, logs: logs, errors: errors, bodyText: clip(body, MAX_BODY_CHARS) }, "*");
  }
  // 画像などの読み込み（load）は待たない。HTML の解析が終わってから 300ms 後に送る。
  document.addEventListener("DOMContentLoaded", function () { schedule(send, 300); });

  // runId を学習者のコードから読めないように、このスクリプト要素を取り除く。
  var self = document.currentScript;
  if (self && self.parentNode) self.parentNode.removeChild(self);
})();`;
}

/**
 * iframe の srcdoc を組み立てる。並び:
 * ①結果を集めるスクリプト ②学習者の HTML（インライン JS にもガード入り） ③`<style>`（CSS） ④`<script>`（ガード入りの JS を動かす）
 *
 * ④の JS は `<` をエスケープした JSON 文字列として埋め込み、①が用意した関数で script 要素を作って
 * 差し込む。学習者の JS が HTML の字句解析に触れないので、`</script>` や `<!--<script` が文字列中に
 * あっても壊れない。
 */
export function buildSrcdoc(
  files: { html: string; css: string; js: string },
  runId: string,
): string {
  const instrumented = instrumentLoops(files.js);
  // 差し込みに失敗したら元の JS をそのまま入れ、ブラウザ自身の構文エラーを拾わせる。
  const js = instrumented.ok ? instrumented.code : files.js;
  // HTML の中のインライン JS（<script> と on* 属性）にもガードを入れる。番号は JS の続きから。
  // 差し込みで思わぬ例外が出ても実行は止めず、元の HTML をそのまま使う。
  let html = files.html;
  try {
    html = instrumentHtml(files.html, instrumented.ok ? instrumented.loops : 0).html;
  } catch {
    html = files.html;
  }

  return (
    `<!doctype html><html><head><meta charset="utf-8">` +
    `<script>${collectorScript(runId)}</script></head><body>` +
    `${html}\n` +
    `<style>${escapeClosingStyle(files.css)}</style>` +
    `<script>${RUN_LEARNER_FN}(${jsonForScript(js)});</script>` +
    `</body></html>`
  );
}
