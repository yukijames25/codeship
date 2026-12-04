import { parse as parseJs, type Node } from "acorn";
import { full } from "acorn-walk";
import { parse as parseHtml } from "node-html-parser";
import postcss from "postcss";
import type { Check } from "@/lib/content/schema";
import { LOOP_LIMIT_ERROR, type RunResult } from "@/lib/runner/srcdoc";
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

function jsNodeCheck(node: string, js: string, wantPresent: boolean): CheckOutcome {
  const parsed = parseScript(js);
  if (!parsed.ok) {
    return {
      status: "violated",
      note: `構文エラーのため判定できませんでした（${parsed.line}行目）`,
    };
  }
  let found = false;
  full(parsed.ast, (n) => {
    if (n.type === node) found = true;
  });
  return { status: found === wantPresent ? "ok" : "violated" };
}

function cssHas(check: Extract<Check, { type: "css_has" }>, css: string): CheckOutcome {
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
  const prop = check.property.toLowerCase();
  const wanted = check.selector === undefined ? null : norm(check.selector);
  let found = false;
  root.walkRules((rule) => {
    if (wanted !== null) {
      const sels = [norm(rule.selector), ...rule.selectors.map(norm)];
      if (!sels.includes(wanted)) return;
    }
    rule.each((child) => {
      if (child.type === "decl" && child.prop.toLowerCase() === prop) found = true;
    });
  });
  return { status: found ? "ok" : "violated" };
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
      return jsNodeCheck(check.node, input.js, true);
    case "js_not_uses":
      return jsNodeCheck(check.node, input.js, false);
    case "console_equals": {
      const { run } = input;
      if (run.timedOut || run.errors.includes(LOOP_LIMIT_ERROR)) {
        return { status: "violated", note: "実行が止まらなかったので中断しました" };
      }
      const got = run.logs.map((l) => l.trim());
      const want = check.lines.map((l) => l.trim());
      const same = got.length === want.length && got.every((l, i) => l === want[i]);
      return { status: same ? "ok" : "violated" };
    }
    case "text_includes":
      return { status: norm(input.run.bodyText).includes(norm(check.text)) ? "ok" : "violated" };
    case "html_has":
      return htmlHas(check, input);
    case "css_has":
      return cssHas(check, input.css);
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
