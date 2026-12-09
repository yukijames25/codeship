import type { ProjectFiles } from "./files";
import type { ProjectGuide, TemplateId } from "./templates";

/**
 * プロジェクトがどのひな形から始まったか。projects に列が無いので、中身から決める:
 * シフト管理のひな形にだけある `lib/store.js` があれば "shift"、無ければ "empty"。
 * （あとで学習者が消したり、空から同じ名前で作ったりすると外れる。道すじを出すかどうかにだけ使う）
 */
export function guideTemplateOf(files: ProjectFiles): TemplateId {
  return Object.hasOwn(files, "lib/store.js") ? "shift" : "empty";
}

type Lookup = (id: string) => { title: string } | null;

/** 道すじの related に出てくる課題・解説の題名（id → 題名）。見つからない id は入れない（画面では id のまま出す） */
export function relatedTitlesFor(
  guide: ProjectGuide | null,
  { assignment, lesson }: { assignment: Lookup; lesson: Lookup },
): { assignments: Record<string, string>; lessons: Record<string, string> } {
  const out = { assignments: {} as Record<string, string>, lessons: {} as Record<string, string> };
  if (!guide) return out;
  for (const step of guide.steps) {
    for (const id of step.related.assignments) {
      const a = assignment(id);
      if (a) out.assignments[id] = a.title;
    }
    for (const id of step.related.lessons) {
      const l = lesson(id);
      if (l) out.lessons[id] = l.title;
    }
  }
  return out;
}
