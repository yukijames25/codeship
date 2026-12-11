import type { Lesson } from "./content/lesson";
import { sortExtraAssignments, type Assignment, type FileKind } from "./content/schema";

// 並べ方は読み込み（content/load.ts）でも使うので schema.ts に置き、ここからも出す
export { sortExtraAssignments };

export type CourseItem =
  | { kind: "lesson"; lesson: Lesson }
  | { kind: "assignment"; assignment: Assignment };

export interface CourseDay {
  day: number;
  items: CourseItem[];
}

function itemId(i: CourseItem): string {
  return i.kind === "lesson" ? i.lesson.id : i.assignment.id;
}
function itemOrder(i: CourseItem): number {
  return i.kind === "lesson" ? i.lesson.order : i.assignment.order;
}

function compareItems(a: CourseItem, b: CourseItem): number {
  if (itemOrder(a) !== itemOrder(b)) return itemOrder(a) - itemOrder(b);
  if (a.kind !== b.kind) return a.kind === "lesson" ? -1 : 1;
  const ia = itemId(a);
  const ib = itemId(b);
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

export function buildCourse(assignments: Assignment[], lessons: Lesson[]): CourseDay[] {
  const byDay = new Map<number, CourseItem[]>();
  const push = (day: number, item: CourseItem) => {
    const list = byDay.get(day);
    if (list) list.push(item);
    else byDay.set(day, [item]);
  };
  for (const lesson of lessons) push(lesson.day, { kind: "lesson", lesson });
  for (const assignment of assignments) push(assignment.day, { kind: "assignment", assignment });
  return [...byDay.keys()]
    .sort((a, b) => a - b)
    .map((day) => ({ day, items: byDay.get(day)!.sort(compareItems) }));
}

export type NextItem = { kind: "lesson" | "assignment"; id: string; title: string } | null;

/** コースの順で、kind と id で見つけた項目の次の項目。最後の項目か、見つからなければ null */
function nextAfter(course: CourseDay[], kind: CourseItem["kind"], id: string): NextItem {
  const flat = course.flatMap((d) => d.items);
  const idx = flat.findIndex((i) => i.kind === kind && itemId(i) === id);
  if (idx < 0 || idx + 1 >= flat.length) return null;
  const next = flat[idx + 1];
  return next.kind === "lesson"
    ? { kind: "lesson", id: next.lesson.id, title: next.lesson.title }
    : { kind: "assignment", id: next.assignment.id, title: next.assignment.title };
}

export function nextAfterLesson(course: CourseDay[], lessonId: string): NextItem {
  return nextAfter(course, "lesson", lessonId);
}

/** 課題の採点結果の下に出す「次へ」用: コースの順で、その課題の次の項目 */
export function nextAfterAssignment(course: CourseDay[], assignmentId: string): NextItem {
  return nextAfter(course, "assignment", assignmentId);
}

/**
 * ホームの「まず解説を読もう」用: コースの順で、その課題より前にある解説（0日目を含む）。
 * submittedIds を渡すと、その課題より前で最後に提出した課題の後ろからだけ数える。
 * 読んだ印はブラウザにしか無いので、別の端末やデータを消したあとでも、提出済みの課題より前の解説へは戻さない。
 * 課題がコースに無いときは空。
 */
export function lessonsBefore(
  course: CourseDay[],
  assignmentId: string,
  submittedIds?: ReadonlySet<string>,
): { id: string; title: string }[] {
  const flat = course.flatMap((d) => d.items);
  const idx = flat.findIndex((i) => i.kind === "assignment" && i.assignment.id === assignmentId);
  if (idx < 0) return [];
  let start = 0;
  if (submittedIds) {
    for (let j = idx - 1; j >= 0; j--) {
      const item = flat[j];
      if (item.kind === "assignment" && submittedIds.has(item.assignment.id)) {
        start = j + 1;
        break;
      }
    }
  }
  return flat
    .slice(start, idx)
    .flatMap((i) => (i.kind === "lesson" ? [{ id: i.lesson.id, title: i.lesson.title }] : []));
}

/**
 * 発展課題の採点結果の下に出す「次へ」用: 発展課題の並び（after_day → order → id）で、その次の発展課題。
 * 最後か見つからなければ null（nextLinkFor で課題一覧へ）。必須の流れには入れない（設計書 2026-12-11 D4）。
 */
export function nextAfterExtra(extras: readonly Assignment[], assignmentId: string): NextItem {
  const sorted = sortExtraAssignments(extras);
  const idx = sorted.findIndex((a) => a.id === assignmentId);
  if (idx < 0 || idx + 1 >= sorted.length) return null;
  const next = sorted[idx + 1];
  return { kind: "assignment", id: next.id, title: next.title };
}

/** 発展課題の解説の「次へ」用: その解説を指す発展課題（並びの最初の1つ）。無ければ null */
export function extraAssignmentForLesson(extras: readonly Assignment[], lessonId: string): NextItem {
  const a = sortExtraAssignments(extras).find((x) => x.lesson === lessonId);
  return a ? { kind: "assignment", id: a.id, title: a.title } : null;
}

/** 発展課題の「おすすめ: N日目のあと」 */
export function extraRecommendLabel(a: Pick<Assignment, "afterDay" | "day">): string {
  return `おすすめ: ${a.afterDay ?? a.day}日目のあと`;
}

/**
 * 課題ページの採点結果の下の「次へ」のリンク。
 * 発展課題は必須の流れに入れず、次の発展課題（無ければ課題一覧）へ（設計書 2026-12-11 D4）。
 * 必須の課題はコースの次の項目へ。コースの最後なら、課題一覧ではなくホームへ案内する。
 */
export function nextLinkForAssignment(
  assignment: Pick<Assignment, "id" | "track">,
  course: CourseDay[],
  extras: readonly Assignment[],
): { href: string; label: string } {
  if (assignment.track === "extra") return nextLinkFor(nextAfterExtra(extras, assignment.id));
  const next = nextAfterAssignment(course, assignment.id);
  return next ? nextLinkFor(next) : { href: "/", label: "ホームへ" };
}

/**
 * 解説ページの「次へ」のリンク。発展課題の解説はコースの流れに無いので、
 * その解説を指す発展課題（無ければ課題一覧）へ。必須の解説はコースの次の項目（最後なら課題一覧）へ。
 */
export function nextLinkForLesson(
  lesson: Pick<Lesson, "id" | "track">,
  course: CourseDay[],
  extras: readonly Assignment[],
): { href: string; label: string } {
  return lesson.track === "extra"
    ? nextLinkFor(extraAssignmentForLesson(extras, lesson.id))
    : nextLinkFor(nextAfterLesson(course, lesson.id));
}

export function nextLinkFor(next: NextItem): { href: string; label: string } {
  if (!next) return { href: "/assignments", label: "課題一覧へ" };
  return next.kind === "lesson"
    ? { href: `/lessons/${next.id}`, label: `次へ: 解説『${next.title}』` }
    : { href: `/assignments/${next.id}`, label: `次へ: 課題『${next.title}』` };
}

const WRITE_IN_LABELS: Record<FileKind, string> = {
  html: "HTML タブ（HTML）",
  css: "CSS タブ（CSS）",
  js: "JS タブ（JavaScript）",
};

const TAB_NAMES: Record<FileKind, string> = { html: "HTML タブ", css: "CSS タブ", js: "JS タブ" };

/** 課題で書くタブのすべて（writeTabs が無ければ writeIn だけ）。 */
export function writeTabsOf(a: { writeIn: FileKind; writeTabs?: FileKind[] }): FileKind[] {
  return a.writeTabs ?? [a.writeIn];
}

/** 名前を、「と」の前は空けず、あとに空白を入れてつなぐ。2つなら「Aと B」、3つなら「A、Bと C」（タブの名前はかなで終わる）。 */
function joinTabNames(names: readonly string[]): string {
  return `${names.slice(0, -1).join("、")}と ${names[names.length - 1]}`;
}

/** 課題でどのタブに書くかを、学習者向けの言葉で返す。1つなら言語名も添え、2つ以上はタブの名前をつなぐ。 */
export function writeInLabel(k: FileKind | readonly FileKind[]): string {
  const kinds: readonly FileKind[] = typeof k === "string" ? [k] : k;
  if (kinds.length === 1) return WRITE_IN_LABELS[kinds[0]];
  return joinTabNames(kinds.map((x) => TAB_NAMES[x]));
}
