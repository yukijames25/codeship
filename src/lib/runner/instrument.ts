import { parse, type Node } from "acorn";
import { full } from "acorn-walk";
import MagicString from "magic-string";

export const LOOP_GUARD_FN = "__codeshipLoopGuard";

export type InstrumentResult =
  /** loops: 差し込んだループの数（番号は firstId から firstId + loops - 1） */
  | { ok: true; code: string; loops: number }
  | { ok: false; error: { message: string; line: number; column: number } };

type LoopNode = Node & { body: Node };

const LOOP_TYPES = new Set([
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
  "WhileStatement",
  "DoWhileStatement",
]);

export interface InstrumentOptions {
  /** 最初のループに付ける番号（既定 0）。別の JS と番号が重ならないようにずらすのに使う。 */
  firstId?: number;
  /** 関数の外の return を許す（イベントハンドラ属性 on*="..." の中身は関数の本体なので） */
  allowReturnOutsideFunction?: boolean;
  /** ES モジュールとして読む（既定は classic script） */
  sourceType?: "script" | "module";
}

/**
 * 各ループ（for / for-in / for-of / while / do-while）の本体の先頭に
 * `__codeshipLoopGuard(<番号>)` の呼び出しを差し込む。番号は出現順（外側が先、opts.firstId（既定 0）から始まる）。
 * ガード関数の定義は iframe の srcdoc 側にある。
 */
export function instrumentLoops(js: string, opts: InstrumentOptions = {}): InstrumentResult {
  const firstId = opts.firstId ?? 0;
  let ast: Node;
  try {
    ast = parse(js, {
      ecmaVersion: "latest",
      sourceType: opts.sourceType ?? "script",
      locations: true,
      allowReturnOutsideFunction: opts.allowReturnOutsideFunction ?? false,
    });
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
    const call = `${LOOP_GUARD_FN}(${firstId + n});`;
    if (body.type === "BlockStatement") {
      s.appendLeft(body.start + 1, call);
    } else {
      s.appendLeft(body.start, `{ ${call} `);
      s.appendRight(body.end, " }");
    }
  });
  return { ok: true, code: s.toString(), loops: loops.length };
}
