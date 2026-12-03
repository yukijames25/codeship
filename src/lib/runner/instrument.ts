import { parse, type Node } from "acorn";
import { full } from "acorn-walk";
import MagicString from "magic-string";

export const LOOP_GUARD_FN = "__codeshipLoopGuard";

export type InstrumentResult =
  | { ok: true; code: string }
  | { ok: false; error: { message: string; line: number; column: number } };

type LoopNode = Node & { body: Node };

const LOOP_TYPES = new Set([
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
  "WhileStatement",
  "DoWhileStatement",
]);

/**
 * 各ループ（for / for-in / for-of / while / do-while）の本体の先頭に
 * `__codeshipLoopGuard(<番号>)` の呼び出しを差し込む。番号は出現順（外側が先、0 始まり）。
 * ガード関数の定義は iframe の srcdoc 側にある。
 */
export function instrumentLoops(js: string): InstrumentResult {
  let ast: Node;
  try {
    ast = parse(js, { ecmaVersion: "latest", sourceType: "script", locations: true });
  } catch (e) {
    const err = e as { message?: string; loc?: { line: number; column: number } };
    return {
      ok: false,
      error: {
        message: String(err.message ?? e),
        line: err.loc?.line ?? 1,
        column: err.loc?.column ?? 0,
      },
    };
  }

  const loops: LoopNode[] = [];
  full(ast, (node) => {
    if (LOOP_TYPES.has(node.type)) loops.push(node as LoopNode);
  });
  // full は子を先に訪れるので、ソース上の開始位置で並べ直して出現順（外側が先）にする。
  loops.sort((a, b) => a.start - b.start);

  const s = new MagicString(js);
  loops.forEach((loop, n) => {
    const body = loop.body;
    const call = `${LOOP_GUARD_FN}(${n});`;
    if (body.type === "BlockStatement") {
      s.appendLeft(body.start + 1, call);
    } else {
      s.appendLeft(body.start, `{ ${call} `);
      s.appendRight(body.end, " }");
    }
  });
  return { ok: true, code: s.toString() };
}
