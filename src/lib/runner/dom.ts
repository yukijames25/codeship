import { MAX_DOM_VALUE_CHARS } from "@/config/limits";

/** 実行のときに iframe の中で調べるもの（課題の基準から作る。probesFor を参照） */
export interface DomProbes {
  /** querySelectorAll で数えるセレクタ */
  selectors: string[];
  /** CSS の一番外側の規則で調べる（セレクタ, プロパティ）。selector が null なら、どの規則でもよい */
  css: { selector: string | null; property: string }[];
}

export interface SelectorCount {
  selector: string;
  count: number;
}

export interface CssDeclFact {
  selector: string | null;
  property: string;
  /** ブラウザが受け入れた値。当てはまる一番外側の規則に値が無ければ "" */
  value: string;
}

/** ブラウザが読んだ HTML と CSS の事実（RunResult.dom） */
export interface DomFacts {
  selectorCounts: SelectorCount[];
  cssDecls: CssDeclFact[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * iframe から届いた dom を、probes にあるものだけに絞って型をそろえる。
 * 形のおかしい項目は落とし、値は MAX_DOM_VALUE_CHARS で切る。オブジェクトでなければ undefined。
 */
export function toDomFacts(v: unknown, probes: DomProbes): DomFacts | undefined {
  if (!isRecord(v)) return undefined;

  const selectorCounts: SelectorCount[] = [];
  for (const e of asList(v.selectorCounts)) {
    if (!isRecord(e)) continue;
    const { selector, count } = e;
    if (typeof selector !== "string" || !probes.selectors.includes(selector)) continue;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) continue;
    selectorCounts.push({ selector, count });
  }

  const cssDecls: CssDeclFact[] = [];
  for (const e of asList(v.cssDecls)) {
    if (!isRecord(e)) continue;
    const { selector, property, value } = e;
    if (selector !== null && typeof selector !== "string") continue;
    if (typeof property !== "string" || typeof value !== "string") continue;
    if (!probes.css.some((p) => p.selector === selector && p.property === property)) continue;
    cssDecls.push({ selector, property, value: value.slice(0, MAX_DOM_VALUE_CHARS) });
  }

  return { selectorCounts, cssDecls };
}
