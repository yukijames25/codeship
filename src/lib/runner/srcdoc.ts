import { LOOP_MAX_ITERATIONS, LOOP_MAX_MS, MAX_DOM_VALUE_CHARS } from "@/config/limits";
import type { DomFacts, DomProbes } from "@/lib/runner/dom";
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
  /** ブラウザが読んだ HTML と CSS の事実。probes を渡して実行したときだけある */
  dom?: DomFacts;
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

/** 結果を集めるスクリプト（iframe の中で最初に動く）。probes があれば、ブラウザが読んだ HTML と CSS の事実も集める。 */
function collectorScript(runId: string, probes: DomProbes | null): string {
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
  var PROBES = ${jsonForScript(probes)};
  var MAX_DOM_VALUE_CHARS = ${MAX_DOM_VALUE_CHARS};
  var logs = [];
  var errors = [];
  // 学習者のコードが上書きしても影響を受けないよう、先に取っておく。
  var now = performance.now.bind(performance);
  var schedule = window.setTimeout.bind(window);
  var post = parent.postMessage.bind(parent);
  var apply = Reflect.apply;
  var querySelectorAll = Document.prototype.querySelectorAll;
  var matches = Element.prototype.matches;
  var split = String.prototype.split;
  var toLowerCase = String.prototype.toLowerCase;
  var replace = String.prototype.replace;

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
    if (inLearnerScript && isError(err) && err.name === "SyntaxError") {
      // Chromium は appendChild の失敗として報告する。差し込みの仕組みは学習者に見せない。
      text = "SyntaxError: " + apply(replace, err.message, [/^Failed to execute '[^']*' on '[^']*': /, ""]);
      if (e.lineno >= 1) text += " (" + e.lineno + "行目)";
    }
    push(errors, text);
  });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e.reason;
    if (isError(r) && r.message === LIMIT) return;
    push(errors, fmt(r));
  });

  // ---- ブラウザが読んだ HTML と CSS の事実（PROBES が null なら何もしない） ----
  // セレクタの前後は半角の空白・タブ・改行だけを削る（trim() や \\s は全角の空白 U+3000 まで消してしまう）。
  var ASCII_WS_EDGES = /^[ \\t\\n\\r\\f]+|[ \\t\\n\\r\\f]+$/g;
  var ASCII_WS_RUN = /[ \\t\\n\\r\\f]+/g;
  function normSelector(sel) {
    var s = apply(replace, sel, [ASCII_WS_EDGES, ""]);
    s = apply(replace, s, [ASCII_WS_RUN, " "]);
    return lowerSelectorNames(s);
  }
  // タグ名・疑似クラス・属性名だけを小文字にする（C3 の H1 など）。
  // class と id の名前、属性の値、引用符の中、\\ のすぐあとの1文字は、ブラウザが大文字と小文字を区別するので、そのまま残す。
  var NAME_END = " >+~,.#[]:()*|=^$\\"'\\\\\\t\\n\\r\\f";
  function isNameEnd(ch) {
    for (var q = 0; q < NAME_END.length; q++) if (NAME_END[q] === ch) return true;
    return false;
  }
  function lowerSelectorNames(s) {
    var out = "";
    var i = 0;
    var n = s.length;
    var ch;
    while (i < n) {
      ch = s[i];
      if (ch === "\\\\") {
        out += ch;
        i++;
        if (i < n) { out += s[i]; i++; }
      } else if (ch === '"' || ch === "'") {
        // 引用符の中は、閉じるところまでそのまま
        var quote = ch;
        out += ch;
        i++;
        while (i < n && s[i] !== quote) {
          if (s[i] === "\\\\" && i + 1 < n) { out += s[i]; i++; }
          out += s[i];
          i++;
        }
        if (i < n) { out += s[i]; i++; }
      } else if (ch === "." || ch === "#") {
        // class と id の名前は、名前が終わるまでそのまま
        out += ch;
        i++;
        while (i < n && !isNameEnd(s[i])) { out += s[i]; i++; }
      } else if (ch === "[") {
        // 属性名は小文字にし、比べる記号より後ろ（値）は ] までそのまま
        out += ch;
        i++;
        while (i < n && s[i] !== "]" && s[i] !== "=" && s[i] !== "~" && s[i] !== "|" && s[i] !== "^" && s[i] !== "$" && s[i] !== "*") {
          out += apply(toLowerCase, s[i], []);
          i++;
        }
        while (i < n && s[i] !== "]") {
          if (s[i] === '"' || s[i] === "'") {
            var vq = s[i];
            out += s[i];
            i++;
            while (i < n && s[i] !== vq) {
              if (s[i] === "\\\\" && i + 1 < n) { out += s[i]; i++; }
              out += s[i];
              i++;
            }
            if (i < n) { out += s[i]; i++; }
          } else if (s[i] === "\\\\" && i + 1 < n) {
            out += s[i] + s[i + 1];
            i += 2;
          } else {
            out += s[i];
            i++;
          }
        }
        if (i < n) { out += s[i]; i++; }
      } else {
        out += apply(toLowerCase, ch, []);
        i++;
      }
    }
    return out;
  }
  // probe のセレクタを、ブラウザが selectorText に書く形（ul>li → ul > li）にもしておく。
  // 学習者のコードが動く前に作るので、書き換えの影響を受けない。
  function serializedSelector(sel) {
    try {
      var sheet = new CSSStyleSheet();
      sheet.insertRule(sel + "{}", 0);
      var rule = sheet.cssRules[0];
      if (sheet.cssRules.length === 1 && rule && typeof rule.selectorText === "string") return rule.selectorText;
    } catch (e) {}
    return sel;
  }
  var cssWanted = [];
  if (PROBES !== null) {
    for (var pi = 0; pi < PROBES.css.length; pi++) {
      var ps = PROBES.css[pi].selector;
      cssWanted[pi] = ps === null ? null : [normSelector(ps), normSelector(serializedSelector(ps))];
    }
  }

  var dom = null;
  function snapshot() {
    if (PROBES === null || dom !== null) return;
    dom = { selectorCounts: [], cssDecls: [] };
    var i, j, k;
    for (i = 0; i < PROBES.selectors.length; i++) {
      var sel = PROBES.selectors[i];
      try {
        var n = apply(querySelectorAll, document, [sel]).length;
        dom.selectorCounts[dom.selectorCounts.length] = { selector: sel, count: n };
      } catch (e) {}
    }
    // 一番外側の規則だけを見る。CSS の style が無い（HTML に飲み込まれた）ときは、すべて ""。
    var rules = [];
    try {
      var styles = apply(querySelectorAll, document, ["style"]);
      var style = null;
      for (i = styles.length - 1; i >= 0; i--) {
        if (apply(matches, styles[i], ["[data-codeship-css]"])) { style = styles[i]; break; }
      }
      var cssRules = style && style.sheet ? style.sheet.cssRules : [];
      for (i = 0; i < cssRules.length; i++) {
        var r = cssRules[i];
        if (typeof r.selectorText !== "string" || !r.style) continue;
        var parts = apply(split, r.selectorText, [","]);
        for (j = 0; j < parts.length; j++) parts[j] = normSelector(parts[j]);
        rules[rules.length] = { selectors: parts, style: r.style };
      }
    } catch (e) { rules = []; }
    for (i = 0; i < PROBES.css.length; i++) {
      var probe = PROBES.css[i];
      var wanted = cssWanted[i];
      var value = "";
      for (j = 0; j < rules.length; j++) {
        var hit = wanted === null;
        for (k = 0; !hit && k < rules[j].selectors.length; k++) {
          hit = rules[j].selectors[k] === wanted[0] || rules[j].selectors[k] === wanted[1];
        }
        if (!hit) continue;
        var v = "";
        try { v = rules[j].style.getPropertyValue(probe.property); } catch (e) {}
        if (typeof v === "string" && v !== "") value = v;
      }
      dom.cssDecls[dom.cssDecls.length] = { selector: probe.selector, property: probe.property, value: clip(value, MAX_DOM_VALUE_CHARS) };
    }
  }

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
    // HTML 欄の結果だけを見るため、JS 欄が動く前に事実を集める（JS 欄で作った要素は数えない）。
    try { snapshot(); } catch (e) {}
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
    var message = { type: TYPE, runId: RUN_ID, logs: logs, errors: errors, bodyText: clip(body, MAX_BODY_CHARS) };
    if (PROBES !== null) {
      // HTML 欄が収集用の script を飲み込んだ（閉じていない <textarea> など）ときは、ここで初めて集める。
      try { snapshot(); } catch (e) {}
      message.dom = dom || { selectorCounts: [], cssDecls: [] };
    }
    post(message, "*");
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
 * ①結果を集めるスクリプト ②学習者の HTML（インライン JS にもガード入り） ③`<style data-codeship-css>`（CSS） ④`<script>`（ガード入りの JS を動かす）
 *
 * ④の JS は `<` をエスケープした JSON 文字列として埋め込み、①が用意した関数で script 要素を作って
 * 差し込む。学習者の JS が HTML の字句解析に触れないので、`</script>` や `<!--<script` が文字列中に
 * あっても壊れない。
 *
 * probes を渡すと、①が④の直前（HTML 欄と CSS 欄を読んだあと、JS 欄が動く前）に DOM の事実を集め、結果に `dom` を付ける。
 */
export function buildSrcdoc(
  files: { html: string; css: string; js: string },
  runId: string,
  probes?: DomProbes | null,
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
    `<script>${collectorScript(runId, probes ?? null)}</script></head><body>` +
    `${html}\n` +
    `<style data-codeship-css>${escapeClosingStyle(files.css)}</style>` +
    `<script>${RUN_LEARNER_FN}(${jsonForScript(js)});</script>` +
    `</body></html>`
  );
}
