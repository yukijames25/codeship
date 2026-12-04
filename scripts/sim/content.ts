import path from "node:path";
import { buildCourse, type CourseDay } from "../../src/lib/course";
import { loadAllLessons, type Lesson } from "../../src/lib/content/lesson";
import { loadAllAssignments } from "../../src/lib/content/load";
import type { Assignment } from "../../src/lib/content/schema";

export interface SimContent {
  lessons: Lesson[];
  assignments: Assignment[];
  course: CourseDay[];
}

/** <root>/content にある解説と課題を、あるだけ読む（id・日・数を決め打ちしない）。 */
export function loadSimContent(root: string = process.cwd()): SimContent {
  const lessons = loadAllLessons(path.join(root, "content/lessons"));
  const assignments = loadAllAssignments(path.join(root, "content/assignments"));
  return { lessons, assignments, course: buildCourse(assignments, lessons) };
}
