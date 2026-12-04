import type { Lesson } from "./content/lesson";
import type { Assignment, FileKind } from "./content/schema";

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

export function nextAfterLesson(
  course: CourseDay[],
  lessonId: string,
): { kind: "lesson" | "assignment"; id: string; title: string } | null {
  const flat = course.flatMap((d) => d.items);
  const idx = flat.findIndex((i) => i.kind === "lesson" && i.lesson.id === lessonId);
  if (idx < 0 || idx + 1 >= flat.length) return null;
  const next = flat[idx + 1];
  return next.kind === "lesson"
    ? { kind: "lesson", id: next.lesson.id, title: next.lesson.title }
    : { kind: "assignment", id: next.assignment.id, title: next.assignment.title };
}

/**
 * ホームの「まず解説を読もう」用: コースの順で、その課題より前にある解説（0日目を含む）。
 * 課題がコースに無いときは空。
 */
export function lessonsBefore(course: CourseDay[], assignmentId: string): { id: string; title: string }[] {
  const flat = course.flatMap((d) => d.items);
  const idx = flat.findIndex((i) => i.kind === "assignment" && i.assignment.id === assignmentId);
  if (idx < 0) return [];
  return flat
    .slice(0, idx)
    .flatMap((i) => (i.kind === "lesson" ? [{ id: i.lesson.id, title: i.lesson.title }] : []));
}

export function nextLinkFor(next: ReturnType<typeof nextAfterLesson>): { href: string; label: string } {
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

/** 課題でどのタブに書くかを、学習者向けの言葉で返す。 */
export function writeInLabel(k: FileKind): string {
  return WRITE_IN_LABELS[k];
}
