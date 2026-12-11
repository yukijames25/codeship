import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import type { Assignment } from "./schema";
import { isTryLang, parseTryBlock } from "./try-block";

export interface Lesson {
  id: string;
  title: string;
  /** extra の解説では、その発展課題の after_day と同じ数（並べるためだけに使う） */
  day: number;
  order: number;
  summary: string;
  body: string;
  /** core は日ごとのコースの流れに出る解説。extra は発展課題の解説で、課題から開く（コースの流れには出さない） */
  track: "core" | "extra";
}

export class LessonFileError extends Error {
  constructor(
    public filePath: string,
    message: string,
  ) {
    super(`${filePath}: ${message}`);
    this.name = "LessonFileError";
  }
}

const frontMatterSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    title: z.string().min(1),
    day: z.number().int().min(0),
    order: z.number().int().min(0),
    summary: z.string().min(1),
    track: z.enum(["core", "extra"]).default("core"),
  })
  .strict();

function defaultDir(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "content/lessons");
}

function splitFrontMatter(raw: string): { front: string; body: string } | null {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  if (lines[0] !== "---") return null;
  const end = lines.indexOf("---", 1);
  if (end < 0) return null;
  return { front: lines.slice(1, end).join("\n"), body: lines.slice(end + 1).join("\n").replace(/^\n+/, "") };
}

/** 本文の ```try 系コードブロックを取り出して検証する。 */
function checkTryBlocks(filePath: string, body: string): void {
  const fence = /^```([\w-]*)[^\n]*\n([\s\S]*?)^```[ \t]*$/gm;
  for (const m of body.matchAll(fence)) {
    const lang = m[1];
    if (!isTryLang(lang)) continue;
    try {
      parseTryBlock(lang, m[2].replace(/\n$/, ""));
    } catch (e) {
      throw new LessonFileError(filePath, `try ブロックが正しくありません（${(e as Error).message}）`);
    }
  }
}

/** content/lessons のすべての解説（必須と発展の両方）。id の重複は両方をまとめて調べる */
function readLessons(dir: string): Lesson[] {
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch (e) {
    throw new LessonFileError(dir, `解説ディレクトリを読めません（${(e as Error).message}）`);
  }
  const byId = new Map<string, string>();
  const list: Lesson[] = [];

  for (const file of entries.filter((f) => f.endsWith(".md")).sort()) {
    const filePath = path.join(dir, file);
    const split = splitFrontMatter(fs.readFileSync(filePath, "utf8"));
    if (!split) throw new LessonFileError(filePath, "先頭に --- で囲んだ front matter がありません");
    let data: unknown;
    try {
      data = parse(split.front);
    } catch (e) {
      throw new LessonFileError(filePath, `front matter を読めません（${(e as Error).message}）`);
    }
    const result = frontMatterSchema.safeParse(data);
    if (!result.success) {
      const detail = result.error.issues
        .map((i) => `${i.path.join(".") || "(全体)"}: ${i.message}`)
        .join(" / ");
      throw new LessonFileError(filePath, `形式が正しくありません（${detail}）`);
    }
    const front = result.data;
    const prev = byId.get(front.id);
    if (prev) throw new LessonFileError(filePath, `id「${front.id}」が ${prev} と重複しています`);
    if (path.basename(file, ".md") !== front.id) {
      throw new LessonFileError(filePath, `ファイル名と id が一致しません（id: ${front.id}）`);
    }
    byId.set(front.id, filePath);
    checkTryBlocks(filePath, split.body);
    list.push({ ...front, body: split.body });
  }

  return list.sort((a, b) => a.day - b.day || a.order - b.order);
}

/** コースの日ごとの流れに出す解説（track: core）だけ。発展課題の解説は入れない（設計書 2026-12-11 D6）。 */
export function loadAllLessons(dir: string = defaultDir()): Lesson[] {
  return readLessons(dir).filter((l) => l.track === "core");
}

/** 発展課題の解説（track: extra）だけ。無ければ空。 */
export function loadExtraLessons(dir: string = defaultDir()): Lesson[] {
  return readLessons(dir).filter((l) => l.track === "extra");
}

/** id で解説を1つ探す（キャッシュしない）。必須と発展の両方から探す。 */
export function findLesson(id: string, dir: string = defaultDir()): Lesson | null {
  return readLessons(dir).find((l) => l.id === id) ?? null;
}

let cache: Lesson[] | null = null;

/** id で解説を1つ探す。発展課題の解説も /lessons/<id> で開けるよう、両方から探す。 */
export function getLesson(id: string): Lesson | null {
  // 開発中は編集をすぐ反映するため、本番だけキャッシュする。
  if (process.env.NODE_ENV !== "production") return findLesson(id);
  cache ??= readLessons(defaultDir());
  return cache.find((l) => l.id === id) ?? null;
}

/** 課題が指す解説が実在するか調べる。エラーメッセージの配列を返す（空なら問題なし）。 */
export function checkLessonRefs(assignments: Assignment[], lessons: Lesson[]): string[] {
  const ids = new Set(lessons.map((l) => l.id));
  return assignments
    .filter((a) => !ids.has(a.lesson))
    .map((a) => `課題「${a.id}」が指す解説「${a.lesson}」が content/lessons にありません`);
}

/**
 * 発展課題と解説のつながりを調べる（設計書 2026-12-11 D6）。エラーメッセージの配列を返す（空なら問題なし）。
 * - 必須の課題は、発展課題の解説を指さない（「まず解説を読もう」に発展の解説が出ないように）
 * - 発展課題の解説は、どれかの発展課題から指される（コースの流れに出ないので、指されないと開けない）
 * - 発展課題の解説の day は、それを指す発展課題の after_day と同じ数にする
 */
export function checkExtraLessonRefs(assignments: Assignment[], lessons: Lesson[]): string[] {
  const errors: string[] = [];
  const byId = new Map(lessons.map((l) => [l.id, l]));
  for (const a of assignments) {
    const l = byId.get(a.lesson);
    if (!l) continue;
    if (a.track === "core" && l.track === "extra") {
      errors.push(`必須の課題「${a.id}」が発展課題の解説「${l.id}」を指しています`);
    }
    if (a.track === "extra" && l.track === "extra" && a.afterDay !== undefined && l.day !== a.afterDay) {
      errors.push(`発展課題の解説「${l.id}」の day（${l.day}）が、課題「${a.id}」の after_day（${a.afterDay}）と違います`);
    }
  }
  const pointed = new Set(assignments.filter((a) => a.track === "extra").map((a) => a.lesson));
  for (const l of lessons) {
    if (l.track === "extra" && !pointed.has(l.id)) {
      errors.push(`発展課題の解説「${l.id}」を指す発展課題がありません（コースの流れに出ないので開けません）`);
    }
  }
  return errors;
}

export interface LessonFigure {
  alt: string;
  src: string;
}

/** 本文の画像 `![説明](パス)` をすべて取り出す。 */
export function lessonFigures(body: string): LessonFigure[] {
  const image = /!\[([^\]]*)\]\(\s*([^)\s]*)(?:\s+"[^"]*")?\s*\)/g;
  return [...body.matchAll(image)].map((m) => ({ alt: m[1], src: m[2] }));
}

/** 図は public/lessons/<名前>.svg だけ（外の画像・ほかの形式は使わない） */
const FIGURE_SRC = /^\/lessons\/([a-z0-9][a-z0-9-]*)\.svg$/;

/** 静的な絵だけにする: script・イベント属性・外への参照は使わない。viewBox は縮めて出すために要る */
const SVG_RULES: { bad: RegExp; message: string }[] = [
  { bad: /<script/i, message: "script が入っています" },
  { bad: /\son[a-z]+\s*=/i, message: "on〜= のイベント属性が入っています" },
  { bad: /(?:^|\s)(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/)/i, message: "外への参照（href=\"http…\"）が入っています" },
  { bad: /url\(\s*['"]?\s*(?:https?:|\/\/)/i, message: "外への参照（url(http…)）が入っています" },
];

/**
 * 解説が指す図を調べる。エラーメッセージの配列を返す（空なら問題なし）。
 * 図が public にあるか、説明（alt）が2文字以上で「図」だけでないか、SVG が静的な絵だけか。
 */
export function checkLessonFigures(
  lessons: Lesson[],
  publicDir: string = path.join(/*turbopackIgnore: true*/ process.cwd(), "public"),
): string[] {
  const errors: string[] = [];
  for (const l of lessons) {
    for (const { alt, src } of lessonFigures(l.body)) {
      const where = `解説「${l.id}」の図 ${src}`;
      const text = alt.trim();
      if (text.length < 2 || text.replace(/[\s。、]/g, "") === "図") {
        errors.push(`${where}: 説明（alt）を、図の中身がわかる文で書いてください`);
      }
      const m = FIGURE_SRC.exec(src);
      if (!m) {
        errors.push(`${where}: 図は /lessons/<名前>.svg（public/lessons の SVG）を指してください`);
        continue;
      }
      let svg: string;
      try {
        svg = fs.readFileSync(path.join(publicDir, "lessons", `${m[1]}.svg`), "utf8");
      } catch {
        errors.push(`${where}: public/lessons/${m[1]}.svg がありません`);
        continue;
      }
      const problems = SVG_RULES.filter((r) => r.bad.test(svg)).map((r) => r.message);
      // viewBox は一番外の <svg> 自身に要る（中の marker などの viewBox では足りない）
      if (!/<svg\b[^>]*\sviewBox\s*=/.test(svg)) problems.push("一番外の <svg> に viewBox がありません");
      if (problems.length > 0) errors.push(`${where}: ${problems.join(" / ")}`);
    }
  }
  return errors;
}

export function lessonLengthWarnings(lessons: Lesson[], max = 4000): string[] {
  return lessons
    .filter((l) => l.body.length > max)
    .map((l) => `解説「${l.id}」の本文が ${l.body.length} 文字あります（目安は ${max} 文字以内）`);
}
