import {
  LOOP_MAX_ITERATIONS,
  LOOP_MAX_MS,
  MAX_DOM_VALUE_CHARS,
  RUN_LOG_FLUSH_MS,
  SANDBOX_STORAGE_MAX_CHARS,
  SANDBOX_STORAGE_MAX_KEYS,
} from "@/config/limits";
import type { DomFacts, DomProbes } from "@/lib/runner/dom";
import { instrumentHtml } from "@/lib/runner/instrument-html";
import { instrumentLoops, LOOP_GUARD_FN } from "@/lib/runner/instrument";
import type { SandboxStorage } from "@/lib/runner/sandbox-storage";
import { COLLECT_MESSAGE, RUN_STEP_MESSAGE, SNAPSHOT_MESSAGE, STEP_DONE_MESSAGE } from "@/lib/runner/steps";

export const RUN_RESULT_MESSAGE = "codeship:run-result";
/** iframe → 親: localStorage の代わりの中身全体（変えたタスクの終わりに、最後の中身を1通だけ送る）。{ type, runId, items } */
export const STORAGE_MESSAGE = "codeship:storage";
/** iframe → 親: 最初の結果を送ったあとに増えた console 出力。{ type, runId, logs, errors }（前に送ったあとの増えた分だけ） */
export const RUN_LOG_MESSAGE = "codeship:run-log";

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
function collectorScript(runId: string, probes: DomProbes | null, storage: SandboxStorage): string {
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
  var RUN_LOG_TYPE = ${jsonForScript(RUN_LOG_MESSAGE)};
  var RUN_LOG_FLUSH_MS = ${RUN_LOG_FLUSH_MS};
  var STORAGE_TYPE = ${jsonForScript(STORAGE_MESSAGE)};
  // [キー, 値] の並び（オブジェクトのリテラルにすると、キー "__proto__" が消えてしまう）
  var INITIAL_STORAGE = ${jsonForScript(Object.entries(storage))};
  var STORAGE_MAX_CHARS = ${SANDBOX_STORAGE_MAX_CHARS};
  var STORAGE_MAX_KEYS = ${SANDBOX_STORAGE_MAX_KEYS};
  var RUN_STEP_TYPE = ${jsonForScript(RUN_STEP_MESSAGE)};
  var STEP_DONE_TYPE = ${jsonForScript(STEP_DONE_MESSAGE)};
  var COLLECT_TYPE = ${jsonForScript(COLLECT_MESSAGE)};
  var SNAPSHOT_TYPE = ${jsonForScript(SNAPSHOT_MESSAGE)};
  var logs = [];
  var errors = [];
  // 学習者のコードが上書きしても影響を受けないよう、先に取っておく。
  var now = performance.now.bind(performance);
  var schedule = window.setTimeout.bind(window);
  var post = parent.postMessage.bind(parent);
  var apply = Reflect.apply;
  var arrJoin = Array.prototype.join;
  var strSlice = String.prototype.slice;
  var querySelectorAll = Document.prototype.querySelectorAll;
  var matches = Element.prototype.matches;
  var split = String.prototype.split;
  var toLowerCase = String.prototype.toLowerCase;
  var replace = String.prototype.replace;
  var toStr = String;
  var create = Object.create;
  var defineProperty = Object.defineProperty;
  var DOMExc = DOMException;
  var TypeErr = TypeError;
  var microtask = window.queueMicrotask.bind(window);
  // 自動の操作（親からの fill / click）に使うもの。これも学習者のコードが動く前に取っておく。
  var parentWindow = parent;
  var listen = window.addEventListener.bind(window);
  var stepQuerySelector = Document.prototype.querySelector;
  var stepClick = HTMLElement.prototype.click;
  var stepDispatch = EventTarget.prototype.dispatchEvent;
  var EventCtor = Event;
  var MouseEventCtor = MouseEvent;
  var inputValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  var textareaValueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
  var selectValueSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
  var innerTextGetter = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "innerText").get;
  // 親からのメッセージを読む getter。学習者が MessageEvent.prototype を書き換えても、本物を読む。
  var messageSourceGetter = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "source").get;
  var messageDataGetter = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data").get;

  // 配列への追加。Array.prototype の添字に学習者が setter や書き込み禁止を付けても壊れないよう、
  // 自分の添字として defineProperty で書く（添字への代入は prototype の setter を通る）。
  function append(arr, value) {
    var d = create(null);
    d.value = value; d.writable = true; d.enumerable = true; d.configurable = true;
    defineProperty(arr, arr.length, d);
  }
  function clip(s, max) { return s.length > max ? apply(strSlice, s, [0, max]) : s; }
  // 最初の結果を送ったあとだけ、増えた分を予定して親に送る（件数の上限は logs / errors それぞれ MAX_ENTRIES のまま）。
  var sent = false;
  var sentLogs = 0;
  var sentErrors = 0;
  var lateScheduled = false;
  function flushLate() {
    lateScheduled = false;
    if (logs.length === sentLogs && errors.length === sentErrors) return;
    // 学習者が Array.prototype を変えても壊れないよう、新しい配列に添字で写す（slice や species は使わない）。
    // 失敗しても何も報告しない（エラーを記録すると、また送る予定が増えてしまう）。
    try {
      var newLogs = [];
      var newErrors = [];
      var i;
      for (i = sentLogs; i < logs.length; i++) append(newLogs, logs[i]);
      for (i = sentErrors; i < errors.length; i++) append(newErrors, errors[i]);
      sentLogs = logs.length;
      sentErrors = errors.length;
      flushStorage();
      post({ type: RUN_LOG_TYPE, runId: RUN_ID, logs: newLogs, errors: newErrors }, "*");
    } catch (e) {}
  }
  function push(list, s) {
    if (list.length < MAX_ENTRIES) {
      append(list, clip(toStr(s), MAX_ENTRY_CHARS));
      if (sent && !lateScheduled) { lateScheduled = true; schedule(flushLate, RUN_LOG_FLUSH_MS); }
    }
  }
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
    for (var i = 0; i < args.length; i++) append(out, fmt(args[i]));
    return apply(arrJoin, out, [" "]);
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

  // sandbox の文書では本来の localStorage と sessionStorage も、読むだけで SecurityError になる。
  // メモリ上の代わりに差し替える。localStorage の中身は変えたら親に送り、親が次の実行に渡す。
  // sessionStorage はこの iframe の中だけ（親には送らない）。Proxy は使わないので、
  // localStorage.foo = "x" のような書き方は保存されない（本物と違う点。教えない）。
  // 中身は閉じた変数に持つので、学習者のコードからは6つの操作でしか触れない。
  function makeStorage(initial, onChange) {
    var order = [];
    var map = create(null);
    var chars = 0;
    var i;
    for (i = 0; i < initial.length; i++) {
      var ik = toStr(initial[i][0]);
      var iv = toStr(initial[i][1]);
      if (!(ik in map)) append(order, ik);
      map[ik] = iv;
    }
    for (i = 0; i < order.length; i++) chars += order[i].length + map[order[i]].length;
    function need(name, count, given) {
      if (given < count) {
        throw new TypeErr("Failed to execute '" + name + "' on 'Storage': " + count + " argument" +
          (count > 1 ? "s" : "") + " required, but only " + given + " present.");
      }
    }
    function snapshot() {
      var items = create(null);
      for (var j = 0; j < order.length; j++) items[order[j]] = map[order[j]];
      return items;
    }
    function changed() {
      if (onChange) onChange(snapshot);
    }
    var proto = {
      getItem: function (key) {
        need("getItem", 1, arguments.length);
        var k = toStr(key);
        return k in map ? map[k] : null;
      },
      setItem: function (key, value) {
        need("setItem", 2, arguments.length);
        var k = toStr(key);
        var v = toStr(value);
        var had = k in map;
        var next = chars - (had ? k.length + map[k].length : 0) + k.length + v.length;
        if ((!had && order.length >= STORAGE_MAX_KEYS) || next > STORAGE_MAX_CHARS) {
          throw new DOMExc("Failed to execute 'setItem' on 'Storage': Setting the value of '" + k + "' exceeded the quota.", "QuotaExceededError");
        }
        if (!had) append(order, k);
        map[k] = v;
        chars = next;
        changed();
      },
      removeItem: function (key) {
        need("removeItem", 1, arguments.length);
        var k = toStr(key);
        if (!(k in map)) return;
        chars -= k.length + map[k].length;
        delete map[k];
        var rest = [];
        for (var j = 0; j < order.length; j++) if (order[j] !== k) append(rest, order[j]);
        order = rest;
        changed();
      },
      clear: function () {
        if (order.length === 0) return;
        order = [];
        map = create(null);
        chars = 0;
        changed();
      },
      key: function (index) {
        need("key", 1, arguments.length);
        var n = index >>> 0;
        return n < order.length ? order[n] : null;
      },
    };
    defineProperty(proto, "length", { get: function () { return order.length; }, enumerable: true, configurable: true });
    return create(proto);
  }
  // 変更のたびには送らず、印を付けて、そのタスクの終わり（マイクロタスク）に最後の中身を1通だけ送る。
  // ループで setItem を繰り返しても、親に大きな中身が何通も積まれない。
  // ほかのメッセージを送る前にも flushStorage() を呼び、送る順番を変更の順に保つ。
  var storageDirty = false;
  var storageSnapshot = null;
  function flushStorage() {
    if (!storageDirty) return;
    storageDirty = false;
    post({ type: STORAGE_TYPE, runId: RUN_ID, items: storageSnapshot() }, "*");
  }
  var fakeLocalStorage = makeStorage(INITIAL_STORAGE, function (snapshot) {
    storageSnapshot = snapshot;
    if (storageDirty) return;
    storageDirty = true;
    microtask(flushStorage);
  });
  var fakeSessionStorage = makeStorage([], null);
  try {
    defineProperty(window, "localStorage", { get: function () { return fakeLocalStorage; }, configurable: true });
  } catch (e) {}
  try {
    defineProperty(window, "sessionStorage", { get: function () { return fakeSessionStorage; }, configurable: true });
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
        append(dom.selectorCounts, { selector: sel, count: n });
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
        append(rules, { selectors: parts, style: r.style });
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
      append(dom.cssDecls, { selector: probe.selector, property: probe.property, value: clip(value, MAX_DOM_VALUE_CHARS) });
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

  function send() {
    if (sent) return;
    sent = true;
    var body = "";
    try { body = document.body ? String(document.body.innerText) : ""; } catch (e) {}
    var bodyText = clip(body, MAX_BODY_CHARS);
    // 送るメッセージは1つのリテラルで作る。作ったあとに message.dom = … と代入すると、
    // 学習者が Object.prototype に付けた setter が message（runId 入り）を this にして呼ばれてしまう。
    var message;
    if (PROBES !== null) {
      // HTML 欄が収集用の script を飲み込んだ（閉じていない <textarea> など）ときは、ここで初めて集める。
      try { snapshot(); } catch (e) {}
      message = { type: TYPE, runId: RUN_ID, logs: logs, errors: errors, bodyText: bodyText, dom: dom || { selectorCounts: [], cssDecls: [] } };
    } else {
      message = { type: TYPE, runId: RUN_ID, logs: logs, errors: errors, bodyText: bodyText };
    }
    flushStorage();
    sentLogs = logs.length;
    sentErrors = errors.length;
    post(message, "*");
  }
  // ---- 親からの自動の操作（fill / click）と、今の出力の取り出し ----
  // 受け取るのは、ブラウザが届けた（isTrusted）、親（captured な parent）からのものだけ。学習者が window.postMessage や
  // dispatchEvent で偽の手を送っても、MessageEvent.prototype の getter を書き換えても動かない
  // （source と data は先に取っておいた getter で読む。isTrusted は各イベント自身の書き換えられない property）。
  // 値を入れる setter は、入力欄でない要素に使うと TypeError になるので、その失敗で「入力欄でない」と判断する
  // （instanceof は Symbol.hasInstance を書き換えられるので使わない）。
  function fillValue(el, value) {
    var setters = [inputValueSetter, textareaValueSetter, selectValueSetter];
    for (var i = 0; i < 3; i++) {
      try { apply(setters[i], el, [value]); return true; } catch (e) {}
    }
    return false;
  }
  function fireEvent(el, type) {
    var init = create(null);
    init.bubbles = true;
    apply(stepDispatch, el, [new EventCtor(type, init)]);
  }
  function clickElement(el) {
    try {
      apply(stepClick, el, []);
    } catch (e) {
      // HTMLElement でない（SVG など）要素は、click と同じイベントを起こす
      var init = create(null);
      init.bubbles = true;
      init.cancelable = true;
      apply(stepDispatch, el, [new MouseEventCtor("click", init)]);
    }
  }
  function runStep(step) {
    var el = null;
    try { el = apply(stepQuerySelector, document, [toStr(step.selector)]); } catch (e) {}
    if (!el) return "not-found";
    if (step.kind === "fill") {
      if (!fillValue(el, toStr(step.value))) return "not-input";
      fireEvent(el, "input");
      fireEvent(el, "change");
      return null;
    }
    clickElement(el);
    return null;
  }
  function copyList(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) append(out, list[i]);
    return out;
  }
  listen("message", function (event) {
    if (event.isTrusted !== true) return;
    if (apply(messageSourceGetter, event, []) !== parentWindow) return;
    var data = apply(messageDataGetter, event, []);
    if (data === null || typeof data !== "object") return;
    try {
      if (data.type === RUN_STEP_TYPE) {
        var step = data.step;
        if (step === null || typeof step !== "object" || (step.kind !== "fill" && step.kind !== "click")) return;
        var seq = data.seq;
        var problem = null;
        try { problem = runStep(step); } catch (e) { problem = "not-found"; }
        flushStorage();
        post({ type: STEP_DONE_TYPE, runId: RUN_ID, seq: seq, problem: problem }, "*");
      } else if (data.type === COLLECT_TYPE) {
        var collectSeq = data.seq;
        var text = "";
        try { text = document.body ? toStr(apply(innerTextGetter, document.body, [])) : ""; } catch (e) {}
        var snapLogs = copyList(logs);
        var snapErrors = copyList(errors);
        // ここまでの出力は collect の返事で渡したので、あとから run-log で重ねて送らない。
        sentLogs = logs.length;
        sentErrors = errors.length;
        flushStorage();
        post({ type: SNAPSHOT_TYPE, runId: RUN_ID, seq: collectSeq, logs: snapLogs, errors: snapErrors, bodyText: clip(text, MAX_BODY_CHARS) }, "*");
      }
    } catch (e) {}
  });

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
 *
 * storage は iframe の中の localStorage の代わりの最初の中身（`<` を逃がした JSON で埋め込む）。
 */
export function buildSrcdoc(
  files: { html: string; css: string; js: string },
  runId: string,
  probes?: DomProbes | null,
  storage?: SandboxStorage,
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
    `<script>${collectorScript(runId, probes ?? null, storage ?? {})}</script></head><body>` +
    `${html}\n` +
    `<style data-codeship-css>${escapeClosingStyle(files.css)}</style>` +
    `<script>${RUN_LEARNER_FN}(${jsonForScript(js)});</script>` +
    `</body></html>`
  );
}
