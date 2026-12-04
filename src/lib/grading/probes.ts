import type { Assignment, Check } from "@/lib/content/schema";
import type { DomProbes } from "@/lib/runner/dom";

/** css_has で調べるプロパティ（小文字）。property が文字列なら1つ、配列ならそのすべて */
export function cssProperties(check: Extract<Check, { type: "css_has" }>): string[] {
  const list = typeof check.property === "string" ? [check.property] : check.property;
  return list.map((p) => p.toLowerCase());
}

/** js_uses / js_not_uses で探すノードの種類。node が文字列なら1つ、配列なら「どれか」のすべて */
export function jsNodes(check: Extract<Check, { type: "js_uses" | "js_not_uses" }>): string[] {
  return typeof check.node === "string" ? [check.node] : check.node;
}

/**
 * 課題の基準から、実行のときに iframe の中で調べるものを作る。
 * - selectors: html_has のセレクタ（重複なし、基準の順）
 * - css: css_has のプロパティごとに（selector ?? null, property）と（null, property）。プロパティは小文字。重複なし、最初に出た順
 * 調べるものが無ければ null（実行のときに何も集めない）。
 */
export function probesFor(assignment: Assignment): DomProbes | null {
  const selectors: string[] = [];
  const css: DomProbes["css"] = [];
  const addCss = (selector: string | null, property: string) => {
    if (!css.some((c) => c.selector === selector && c.property === property)) css.push({ selector, property });
  };

  for (const { check } of assignment.criteria) {
    if (check.type === "html_has") {
      if (!selectors.includes(check.selector)) selectors.push(check.selector);
    } else if (check.type === "css_has") {
      for (const property of cssProperties(check)) {
        addCss(check.selector ?? null, property);
        addCss(null, property);
      }
    }
  }

  return selectors.length === 0 && css.length === 0 ? null : { selectors, css };
}
