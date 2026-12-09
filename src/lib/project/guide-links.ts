import type { ProjectFiles } from "./files";
import type { ProjectGuide } from "./guide-types";
import type { TemplateId } from "./templates";

/**
 * プロジェクトがどのひな形から始まったか。projects に列が無いので、中身から決める:
 * シフト管理のひな形にだけある `lib/store.js` があれば "shift"、無ければ "empty"。
 * （あとで学習者が消したり、空から同じ名前で作ったりすると外れる。道すじを出すかどうかにだけ使う）
 */
export function guideTemplateOf(files: ProjectFiles): TemplateId {
  return Object.hasOwn(files, "lib/store.js") ? "shift" : "empty";
}

type Lookup = (id: string) => { title: string } | null;

/**
 * 道すじの related（基礎期の課題・解説の id）から、リンク先と題名を作る。
 * 課題にあれば /assignments/<id>、解説にあれば /lessons/<id>。どちらにも無い id は入れない（画面では文字だけで出す）。
 */
export function relatedLinksFor(
  guide: ProjectGuide | null,
  { assignment, lesson }: { assignment: Lookup; lesson: Lookup },
): Record<string, { href: string; title: string }> {
  const out: Record<string, { href: string; title: string }> = {};
  if (!guide) return out;
  for (const step of guide.steps) {
    for (const id of step.related) {
      if (Object.hasOwn(out, id)) continue;
      const a = assignment(id);
      if (a) {
        out[id] = { href: `/assignments/${encodeURIComponent(id)}`, title: `課題: ${a.title}` };
        continue;
      }
      const l = lesson(id);
      if (l) out[id] = { href: `/lessons/${encodeURIComponent(id)}`, title: `解説: ${l.title}` };
    }
  }
  return out;
}
