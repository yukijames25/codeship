export type TryLang = "try" | "try-html" | "try-css" | "try-js";
export interface TryFiles {
  html: string;
  css: string;
  js: string;
}

const LANGS: readonly string[] = ["try", "try-html", "try-css", "try-js"];

export function isTryLang(lang: string | undefined): lang is TryLang {
  return lang !== undefined && LANGS.includes(lang);
}

const SECTION = /^--- (html|css|js)\s*$/;

/** 解説の「試してみる」コードブロックを html / css / js に分ける。書き方が違えば日本語のエラーを投げる。 */
export function parseTryBlock(lang: TryLang, source: string): TryFiles {
  const files: TryFiles = { html: "", css: "", js: "" };
  if (lang !== "try") {
    files[lang.slice(4) as keyof TryFiles] = source;
    return files;
  }
  const seen = new Set<string>();
  let current: keyof TryFiles | null = null;
  const lines: Record<keyof TryFiles, string[]> = { html: [], css: [], js: [] };
  for (const line of source.split("\n")) {
    const m = SECTION.exec(line);
    if (m) {
      const name = m[1] as keyof TryFiles;
      if (seen.has(name)) throw new Error(`「--- ${name}」の区切りが2回あります`);
      seen.add(name);
      current = name;
      continue;
    }
    if (current === null) {
      if (line.trim() === "") continue;
      throw new Error("最初の区切り（--- html / --- css / --- js）より前に文字があります");
    }
    lines[current].push(line);
  }
  if (current === null) throw new Error("区切り（--- html / --- css / --- js）が1つもありません");
  for (const k of ["html", "css", "js"] as const) files[k] = lines[k].join("\n").replace(/\n+$/, "");
  return files;
}
