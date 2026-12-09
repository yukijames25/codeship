import { PROJECT_FILE_MAX_CHARS, PROJECT_MAX_FILES, PROJECT_TOTAL_MAX_CHARS } from "@/config/limits";

/** プロジェクトのファイル。キーはルートからのパス（例 `index.html`、`lib/crypto.js`）、値は中身 */
export type ProjectFiles = Record<string, string>;

/** 入口のファイル（必須） */
export const ENTRY_FILE = "index.html";

/** ファイル名（拡張子つき）。フォルダは1段までで、フォルダ名に `.` は使わない（`a.js/b.js` のようにファイルと紛れないように） */
const PATH_RE = new RegExp(`^(?:[A-Za-z0-9_-]+/)?[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*\\.(?:html|css|js)$`);

/** プロジェクトのファイルとして使えるパスか（英数字・`-`・`_`・`.`、フォルダは1段まで（名前に `.` なし）、拡張子は .html / .css / .js） */
export function isAllowedPath(path: string): boolean {
  return PATH_RE.test(path);
}

/** 形・パス・上限・`index.html` を確かめる。失敗のメッセージは画面にそのまま出す */
export function validateFiles(
  files: unknown,
): { ok: true; files: ProjectFiles } | { ok: false; message: string } {
  if (typeof files !== "object" || files === null || Array.isArray(files)) {
    return { ok: false, message: "ファイルの形が正しくありません。" };
  }
  const entries = Object.entries(files);
  if (entries.length > PROJECT_MAX_FILES) {
    return { ok: false, message: `ファイルは ${PROJECT_MAX_FILES} 個までです。` };
  }
  const out: ProjectFiles = {};
  let total = 0;
  for (const [path, content] of entries) {
    if (!isAllowedPath(path)) {
      return {
        ok: false,
        message: `「${path}」という名前は使えません。英数字・-・_・. で、拡張子は .html / .css / .js にしてください（フォルダは1段までです）。`,
      };
    }
    if (typeof content !== "string") {
      return { ok: false, message: `「${path}」の中身が正しくありません。` };
    }
    if (content.length > PROJECT_FILE_MAX_CHARS) {
      return {
        ok: false,
        message: `「${path}」が長すぎます。1つのファイルは ${PROJECT_FILE_MAX_CHARS.toLocaleString("ja-JP")} 文字までです。`,
      };
    }
    total += content.length;
    out[path] = content;
  }
  if (total > PROJECT_TOTAL_MAX_CHARS) {
    return {
      ok: false,
      message: `ファイルの合計が長すぎます。合計 ${PROJECT_TOTAL_MAX_CHARS.toLocaleString("ja-JP")} 文字までです。`,
    };
  }
  if (!Object.hasOwn(out, ENTRY_FILE)) {
    return { ok: false, message: `${ENTRY_FILE} が必要です。` };
  }
  return { ok: true, files: out };
}

/** パスの拡張子から Content-Type を決める */
export function contentTypeFor(path: string): string {
  if (path.endsWith(".html")) return "text/html; charset=utf-8";
  if (path.endsWith(".css")) return "text/css; charset=utf-8";
  return "text/javascript; charset=utf-8";
}

/**
 * fromPath のファイルから見た相対の参照 ref を、ルートからのパスにする（`?` と `#` から後ろは捨てる）。
 * `./`・`../`・フォルダを解決する。プロジェクトの外・絶対 URL（`https:`・`//`・`data:` など）・
 * `/` で始まる参照・`\` を含む参照は null。
 */
export function resolveRelative(fromPath: string, ref: string): string | null {
  const cut = ref.search(/[?#]/);
  const path = cut < 0 ? ref : ref.slice(0, cut);
  if (path === "" || path.includes("\\") || path.startsWith("/")) return null;
  // スキーム（`https:`・`data:` など）
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) return null;

  const parts = fromPath.split("/").slice(0, -1);
  const segments = path.split("/");
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (s === ".") continue;
    if (s === "..") {
      if (parts.length === 0) return null;
      parts.pop();
      continue;
    }
    // 途中の空のセグメント（`a//b`）や、最後が `/`（フォルダそのもの）
    if (s === "") return null;
    parts.push(s);
  }
  if (parts.length === 0) return null;
  return parts.join("/");
}
