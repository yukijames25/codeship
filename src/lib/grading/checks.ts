import { parse as parseJs, type Node } from "acorn";
import { parse as parseJsLoose } from "acorn-loose";
import { full } from "acorn-walk";
import { parse as parseHtml } from "node-html-parser";
import postcss from "postcss";
import type { Check } from "@/lib/content/schema";
import type { DomFacts } from "@/lib/runner/dom";
import { LOOP_LIMIT_ERROR, type RunResult } from "@/lib/runner/srcdoc";
import { cssProperties, jsNodes } from "./probes";
import { stripComments } from "./strip-comments";

export interface CheckInput {
  html: string;
  css: string;
  js: string;
  reflection: string;
  run: RunResult;
}
export type CheckStatus = "violated" | "ok" | "pending";
export interface CheckOutcome {
  status: CheckStatus;
  note?: string;
}

const norm = (s: string): string => s.replace(/\s+/g, " ").trim();

type ParseResult = { ok: true; ast: Node } | { ok: false; line: number };

function parseScript(js: string): ParseResult {
  const base = { ecmaVersion: "latest", allowReturnOutsideFunction: false, locations: true } as const;
  try {
    return { ok: true, ast: parseJs(js, { ...base, sourceType: "script" }) };
  } catch (e) {
    const scriptLine = (e as { loc?: { line: number } }).loc?.line ?? 1;
    try {
      return { ok: true, ast: parseJs(js, { ...base, sourceType: "module" }) };
    } catch {
      return { ok: false, line: scriptLine };
    }
  }
}

/**
 * js_uses / js_not_uses の判定。nodes は「どれか」。
 * まず acorn で正しく読み、読めなければ（構文エラー）acorn-loose で読み取れたところだけで判定する。
 * そのときは ok でも違反でも、構文エラーの行を note に付ける。
 */
export function jsNodeCheck(nodes: string[], js: string, wantPresent: boolean): CheckOutcome {
  const parsed = parseScript(js);
  const ast: Node = parsed.ok
    ? parsed.ast
    : parseJsLoose(js, { ecmaVersion: "latest", locations: true });
  let found = false;
  full(ast, (n) => {
    if (nodes.includes(n.type)) found = true;
  });
  const status: CheckStatus = found === wantPresent ? "ok" : "violated";
  if (parsed.ok) return { status };
  return { status, note: `構文エラーがあるので、読み取れたところで判定しました（${parsed.line}行目）` };
}

/** これまでの判定（ブラウザの事実が無いとき）。postcss で読み、どれかのプロパティの宣言があれば ok */
function cssHasFromSource(check: Extract<Check, { type: "css_has" }>, css: string): CheckOutcome {
  let root: postcss.Root;
  try {
    root = postcss.parse(css);
  } catch (e) {
    const line = (e as { line?: number }).line;
    return {
      status: "violated",
      note: `CSS の構文エラーのため判定できませんでした${line ? `（${line}行目）` : ""}`,
    };
  }
  const props = cssProperties(check);
  const wanted = check.selector === undefined ? null : norm(check.selector);
  let found = false;
  root.walkRules((rule) => {
    if (wanted !== null) {
      const sels = [norm(rule.selector), ...rule.selectors.map(norm)];
      if (!sels.includes(wanted)) return;
    }
    rule.each((child) => {
      if (child.type === "decl" && props.includes(child.prop.toLowerCase())) found = true;
    });
  });
  return { status: found ? "ok" : "violated" };
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const asciiTrim = (s: string): string => s.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "");
const MAX_WRITTEN_CHARS = 40;

/**
 * ブラウザが読まなかった宣言の書き方を note にする。
 * どの規則でもプロパティの値が読まれていない（(null, property) がすべて ""）ときだけ、
 * コメントを除いた CSS から最初の「プロパティ：値」の書き方を探して返す。見つからなければ undefined。
 */
export function droppedDeclNote(css: string, properties: string[], dom: DomFacts): string | undefined {
  const allDropped = properties.every((property) =>
    dom.cssDecls.some((d) => d.selector === null && d.property === property && d.value === ""),
  );
  if (!allDropped) return undefined;
  const names = properties.map(escapeRegExp).join("|");
  const m = new RegExp(`(^|[{;\\s])(${names})\\s*[:：]\\s*[^;}\\n]*`, "i").exec(stripComments(css, "css"));
  if (!m) return undefined;
  const written = asciiTrim(m[0].slice(m[1].length)).slice(0, MAX_WRITTEN_CHARS);
  return `\`${written}\` はブラウザに読まれませんでした`;
}

/**
 * css_has の判定。実行のときにブラウザが読んだ値（run.dom）がすべてのプロパティにあればそれを使い、
 * どれかの値が読まれていれば ok。無いもの（古い画面の提出など）があれば、これまでどおり CSS を読んで判定する。
 */
function cssHas(check: Extract<Check, { type: "css_has" }>, input: CheckInput): CheckOutcome {
  const dom = input.run.dom;
  const properties = cssProperties(check);
  const selector = check.selector ?? null;
  const facts = properties.map((property) =>
    dom?.cssDecls.find((d) => d.selector === selector && d.property === property),
  );
  if (!dom || facts.some((f) => f === undefined)) return cssHasFromSource(check, input.css);
  if (facts.some((f) => f !== undefined && f.value !== "")) return { status: "ok" };
  const note = droppedDeclNote(input.css, properties, dom);
  return note === undefined ? { status: "violated" } : { status: "violated", note };
}

/**
 * html_has の数え方。実行のときにブラウザが数えた数（run.dom）があればそれを使う。
 * 無ければ（古い画面の提出や、調べるときに失敗したとき）node-html-parser で HTML を読んで数える。
 */
function htmlHas(check: Extract<Check, { type: "html_has" }>, input: CheckInput): CheckOutcome {
  const fact = input.run.dom?.selectorCounts.find((s) => s.selector === check.selector);
  const count = fact ? fact.count : parseHtml(input.html).querySelectorAll(check.selector).length;
  const min = check.min ?? (check.max === undefined ? 1 : 0);
  const ok = count >= min && (check.max === undefined || count <= check.max);
  return { status: ok ? "ok" : "violated" };
}

function evaluate(check: Check, input: CheckInput): CheckOutcome {
  switch (check.type) {
    case "ai":
      return { status: "pending" };
    case "js_uses":
      return jsNodeCheck(jsNodes(check), input.js, true);
    case "js_not_uses":
      return jsNodeCheck(jsNodes(check), input.js, false);
    case "console_equals": {
      const { run } = input;
      if (run.timedOut || run.errors.includes(LOOP_LIMIT_ERROR)) {
        return { status: "violated", note: "実行が止まらなかったので中断しました" };
      }
      const got = run.logs.map(trimAscii);
      const want = check.lines.map(trimAscii);
      const same = got.length === want.length && got.every((l, i) => l === want[i]);
      return { status: same ? "ok" : "violated" };
    }
    case "text_includes":
      return { status: norm(input.run.bodyText).includes(norm(check.text)) ? "ok" : "violated" };
    case "html_has":
      return htmlHas(check, input);
    case "css_has":
      return cssHas(check, input);
    case "regex": {
      const text =
        check.target === "reflection" ? input.reflection : stripComments(input[check.target], check.target);
      const flags = (check.flags ?? "").replace(/[gy]/g, "");
      const matched = new RegExp(check.pattern, flags).test(text);
      return { status: matched === (check.violatedWhen === "match") ? "violated" : "ok" };
    }
  }
}

/** 基準を判定する。例外は投げず、想定外のときは違反として短い理由を返す。 */
export function runCheck(check: Check, input: CheckInput): CheckOutcome {
  try {
    return evaluate(check, input);
  } catch {
    return { status: "violated", note: "判定中にエラーが起きたため判定できませんでした" };
  }
}

/** 前後の半角の空白・タブ・改行だけを消す。全角の空白（U+3000）は残す */
function trimAscii(s: string): string {
  return s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
}
