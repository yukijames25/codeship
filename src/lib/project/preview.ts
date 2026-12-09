import { parse, type Node } from "acorn";
import { full } from "acorn-walk";
import MagicString from "magic-string";
import { ENTRY_FILE, resolveRelative, type ProjectFiles } from "@/lib/project/files";
import { instrumentLoops } from "@/lib/runner/instrument";
import {
  decodeAttribute,
  findClosingTag,
  RAW_TEXT_ELEMENTS,
  readStartTag,
  type Attr,
} from "@/lib/runner/instrument-html";

/**
 * モジュールの中の相対 import を書きかえる先（import map のキー）。`codeship-project/lib/a.js` のような
 * 「裸の」指定子にする。`data:` URL のモジュールの中では `./a.js` を URL として解決できないので、
 * どこから読んでも同じ文字列で map に当たる形にそろえる。
 */
const MODULE_KEY_PREFIX = "codeship-project/";

/**
 * 見つからない（プロジェクトの外を指す）相対 import を書きかえる先。map に無い裸の指定子なので、
 * ブラウザは読みに行かずに「解決できない」エラーにする。書きかえないと、インラインのモジュールでは
 * `./x.js` や `/x.js` が srcdoc の基準 URL（親＝codeship のページ）から読みに行ってしまう。
 * 範囲外: 文字列リテラルでない動的 import（import(`./${name}.js`)）は書きかえられないので、
 * map に無ければ親のオリジンに読みに行く（Cookie は送られない不透明なオリジンからの読み込み）。
 */
const MISSING_KEY_PREFIX = "codeship-missing/";

/**
 * このプレビューでループガードに付ける番号の始まり。buildSrcdoc は JS 欄と HTML の中のスクリプトに 0 から
 * 番号を付けるので、重ならないよう大きくずらす（番号はループごとの反復回数を数えるのに使う）。
 */
const LOOP_ID_BASE = 1_000_000;

const DATA_URL_PREFIX = "data:text/javascript;base64,";

/**
 * プロジェクトのファイルから、プレビュー用の1枚の HTML を組み立てる（`runInIframe` の `html` に渡す）。
 *
 * - `<link rel="stylesheet" href="（プロジェクトの CSS）">` → `<style>`（中身の `</style` は逃がす）
 * - classic の `<script src="（プロジェクトの JS）">` → 中身を入れた `<script>`（`</script` と `<!--` は逃がす）。
 *   `defer` のものは、読み込みの後に動くよう `data:` URL の `src` にする
 * - `<script type="module">`（インラインも src も）とその中の import は、import map で各 JS ファイルを
 *   `data:text/javascript;base64,…` に対応づけて解決する。モジュールの中の相対 import（`import` /
 *   `export … from` / `import("…")`）は、map のキー（ルートからのパス）に書きかえる
 * - `http(s):` などの URL（CDN）はそのまま残す
 * - 見つからない（またはプロジェクトの外を指す）ファイルは `missing` に入れ、その `<link>` / `<script>` は
 *   取り除き、iframe の中で console.error にも出す。モジュールの中の無い相対 import は、map に無い
 *   裸の指定子に書きかえる（親のオリジンには読みに行かせない）
 *
 * モジュールの中のループにもガードを入れる（classic のものは buildSrcdoc が入れる）。
 */
export function buildPreviewHtml(files: ProjectFiles): { html: string; missing: string[] } {
  const index = Object.hasOwn(files, ENTRY_FILE) ? files[ENTRY_FILE] : undefined;
  if (index === undefined) return { html: "", missing: [ENTRY_FILE] };

  const missing: string[] = [];
  const addMissing = (ref: string) => {
    if (!missing.includes(ref)) missing.push(ref);
  };
  const has = (path: string, ext: string) => Object.hasOwn(files, path) && path.endsWith(ext);

  let nextLoopId = LOOP_ID_BASE;
  const modules = new Map<string, { code: string; deps: string[]; missing: string[] }>();
  /** プロジェクトの JS ファイルをモジュールとして書きかえる（1回だけ） */
  function moduleOf(path: string) {
    let m = modules.get(path);
    if (!m) {
      const r = rewriteModule(files[path], path, files, nextLoopId);
      nextLoopId += r.loops;
      m = r;
      modules.set(path, m);
    }
    return m;
  }
  const visited = new Set<string>();
  /** 入口のモジュールから import をたどり、見つからないファイルを集める */
  function visit(deps: string[], depMissing: string[]) {
    depMissing.forEach(addMissing);
    for (const dep of deps) {
      if (visited.has(dep)) continue;
      visited.add(dep);
      const m = moduleOf(dep);
      visit(m.deps, m.missing);
    }
  }
  let usesModules = false;

  const edits: { start: number; end: number; text: string }[] = [];
  const html = index;
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt < 0) break;
    const next = html[lt + 1] ?? "";
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (next === "!" || next === "?" || next === "/") {
      const end = html.indexOf(">", lt + 1);
      i = end < 0 ? n : end + 1;
      continue;
    }
    if (!/[a-zA-Z]/.test(next)) {
      i = lt + 1;
      continue;
    }

    const tag = readStartTag(html, lt);
    const name = tag.name.toLowerCase();

    if (name === "link") {
      i = tag.end;
      const rel = attrValue(tag.attrs, "rel");
      const href = trimUrl(attrValue(tag.attrs, "href"));
      if (rel === null || href === null || !rel.toLowerCase().split(/\s+/).includes("stylesheet")) continue;
      if (isUrl(href)) continue;
      const path = resolveRelative(ENTRY_FILE, href);
      if (path === null || !has(path, ".css")) {
        addMissing(path ?? href);
        edits.push({ start: lt, end: tag.end, text: "" });
        continue;
      }
      const media = attrValue(tag.attrs, "media");
      const mediaAttr = media === null ? "" : ` media="${escapeAttribute(media)}"`;
      edits.push({ start: lt, end: tag.end, text: `<style${mediaAttr}>${escapeStyle(files[path])}</style>` });
      continue;
    }

    if (name === "script") {
      const close = findClosingTag(html, "script", tag.end);
      const contentEnd = close < 0 ? n : close;
      const closeEnd = close < 0 ? n : endOfTag(html, close);
      i = closeEnd;
      const kind = scriptKind(attrValue(tag.attrs, "type"));
      const src = trimUrl(attrValue(tag.attrs, "src"));

      if (kind === "module") {
        usesModules = true;
        if (src === null) {
          // インラインのモジュール: index.html から見た相対 import を書きかえる
          const r = rewriteModule(html.slice(tag.end, contentEnd), ENTRY_FILE, files, nextLoopId);
          nextLoopId += r.loops;
          visit(r.deps, r.missing);
          edits.push({ start: tag.end, end: contentEnd, text: escapeScript(r.code) });
          continue;
        }
        if (isUrl(src)) continue;
        const path = resolveRelative(ENTRY_FILE, src);
        if (path === null || !has(path, ".js")) {
          addMissing(path ?? src);
          edits.push({ start: lt, end: closeEnd, text: "" });
          continue;
        }
        visit([path], []);
        const asyncAttr = attrValue(tag.attrs, "async") === null ? "" : " async";
        edits.push({
          start: lt,
          end: closeEnd,
          text: `<script type="module"${asyncAttr} src="${toDataUrl(moduleOf(path).code)}"></script>`,
        });
        continue;
      }

      if (kind === "classic" && attrValue(tag.attrs, "nomodule") !== null) {
        // モジュールに対応したブラウザは nomodule の script を動かさない（読みにも行かない）
        edits.push({ start: lt, end: closeEnd, text: "" });
        continue;
      }
      if (kind === "classic" && src !== null) {
        if (isUrl(src)) continue;
        const path = resolveRelative(ENTRY_FILE, src);
        if (path === null || !has(path, ".js")) {
          addMissing(path ?? src);
          edits.push({ start: lt, end: closeEnd, text: "" });
          continue;
        }
        const code = files[path];
        if (attrValue(tag.attrs, "defer") !== null) {
          // インラインの script は defer できないので、data: URL のまま読ませる（ガードはここで入れる）
          const r = instrumentLoops(code, { firstId: nextLoopId });
          if (r.ok) nextLoopId += r.loops;
          edits.push({ start: lt, end: closeEnd, text: `<script defer src="${toDataUrl(r.ok ? r.code : code)}"></script>` });
        } else {
          edits.push({ start: lt, end: closeEnd, text: `<script>${escapeScript(code)}</script>` });
        }
      }
      continue;
    }

    if (name === "plaintext") {
      i = n;
    } else if (RAW_TEXT_ELEMENTS.has(name)) {
      const close = findClosingTag(html, name, tag.end);
      i = close < 0 ? n : close;
    } else {
      i = tag.end;
    }
  }

  let out = html;
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  }

  let head = "";
  if (missing.length > 0) {
    head += `<script>console.error(${jsonForScript(`見つからないファイルがあります: ${missing.join(", ")}`)});</script>`;
  }
  if (usesModules) {
    const imports: Record<string, string> = {};
    for (const path of Object.keys(files).sort()) {
      if (!path.endsWith(".js")) continue;
      const url = toDataUrl(moduleOf(path).code);
      imports[`./${path}`] = url;
      imports[MODULE_KEY_PREFIX + path] = url;
    }
    head += `<script type="importmap">${jsonForScript({ imports })}</script>`;
  }
  return { html: head + out, missing };
}

/**
 * モジュールの相対 import を map のキーに書きかえ、ループにガードを入れる。
 * deps: 読むプロジェクトのファイル。missing: 見つからない（外を指す）相対 import。
 * 構文エラーなら元のまま返す（ブラウザ自身のエラーを見せる）。
 */
function rewriteModule(
  code: string,
  fromPath: string,
  files: ProjectFiles,
  firstLoopId: number,
): { code: string; deps: string[]; missing: string[]; loops: number } {
  let ast: Node;
  try {
    ast = parse(code, { ecmaVersion: "latest", sourceType: "module" });
  } catch {
    return { code, deps: [], missing: [], loops: 0 };
  }
  const sources: Node[] = [];
  full(ast, (node) => {
    const source = (node as Node & { source?: Node | null }).source;
    if (
      (node.type === "ImportDeclaration" ||
        node.type === "ExportNamedDeclaration" ||
        node.type === "ExportAllDeclaration" ||
        node.type === "ImportExpression") &&
      source &&
      source.type === "Literal"
    ) {
      sources.push(source);
    }
  });

  const deps: string[] = [];
  const missing: string[] = [];
  const s = new MagicString(code);
  for (const source of sources) {
    const spec = (source as Node & { value: unknown }).value;
    if (typeof spec !== "string" || !isRelativeSpecifier(spec)) continue;
    const path = resolveRelative(fromPath, spec);
    if (path === null || !Object.hasOwn(files, path) || !path.endsWith(".js")) {
      missing.push(path ?? spec);
      s.overwrite(source.start, source.end, JSON.stringify(MISSING_KEY_PREFIX + (path ?? spec)));
      continue;
    }
    s.overwrite(source.start, source.end, JSON.stringify(MODULE_KEY_PREFIX + path));
    if (!deps.includes(path)) deps.push(path);
  }
  const rewritten = s.toString();
  const r = instrumentLoops(rewritten, { firstId: firstLoopId, sourceType: "module" });
  return r.ok
    ? { code: r.code, deps, missing, loops: r.loops }
    : { code: rewritten, deps, missing, loops: 0 };
}

/** 属性の値（文字参照を読んだもの）。無い属性は null、値の無い属性は "" */
function attrValue(attrs: Attr[], name: string): string | null {
  const a = attrs.find((x) => x.name.toLowerCase() === name);
  if (!a) return null;
  if (a.value === null) return "";
  return decodeAttribute(a.value) ?? a.value;
}

const CLASSIC_TYPES = new Set([
  "",
  "text/javascript",
  "application/javascript",
  "application/ecmascript",
  "application/x-javascript",
  "application/x-ecmascript",
  "text/ecmascript",
  "text/jscript",
  "text/livescript",
  "text/x-javascript",
  "text/x-ecmascript",
]);

function scriptKind(type: string | null): "classic" | "module" | "other" {
  if (type === null) return "classic";
  const t = type.trim().toLowerCase();
  if (t === "module") return "module";
  return CLASSIC_TYPES.has(t) ? "classic" : "other";
}

/** URL の属性の前後の空白（ASCII）を、ブラウザと同じく取り除く */
function trimUrl(v: string | null): string | null {
  return v === null ? null : v.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "");
}

/** スキームつきの URL か `//` で始まる URL（プロジェクトのファイルではない） */
function isUrl(ref: string): boolean {
  const t = ref.trim();
  return /^[A-Za-z][A-Za-z0-9+.-]*:/.test(t) || t.startsWith("//");
}

/** モジュールの指定子のうち、ファイルからの相対（`./`・`../`・`/`）のもの */
function isRelativeSpecifier(spec: string): boolean {
  return spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("/");
}

/** 終了タグ `</name ...>` の `>` の次 */
function endOfTag(html: string, from: number): number {
  const gt = html.indexOf(">", from);
  return gt < 0 ? html.length : gt + 1;
}

/** `<script>` の中に入れる JS が、要素を閉じたり script data escaped 状態に入ったりしないようにする */
function escapeScript(js: string): string {
  return js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

function escapeStyle(css: string): string {
  return css.replace(/<\/(style)/gi, "<\\/$1");
}

function escapeAttribute(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

function jsonForScript(v: unknown): string {
  return JSON.stringify(v).replace(/</g, "\\u003c");
}

function toDataUrl(js: string): string {
  const bytes = new TextEncoder().encode(js);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return DATA_URL_PREFIX + btoa(binary);
}
