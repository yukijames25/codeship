import { z } from "zod";
import { hasLongOverlap } from "@/lib/review/result";
import { REFLECTION_FALLBACK_NOTE } from "@/lib/screen-text";

/** 考察の基準 1 つ分の、確かめたあとの AI の判定（§6.1） */
export interface ParsedVerdict {
  criterionId: string;
  fits: boolean;
  mistakeId: string | null;
  note: string;
  /** AI のひとことが使えず、決まった文に置きかえた */
  noteReplaced: boolean;
}

const NOTE_MAX = 120;
const OVERLAP_MIN = 30;

// 形の外れで判定全体を捨てないよう、要素の中身は unknown で受けて個別に確かめる
const outputSchema = z.object({
  criteria: z.array(
    z
      .object({
        id: z.unknown().optional(),
        fits: z.unknown().optional(),
        mistakeId: z.unknown().optional(),
        note: z.unknown().optional(),
      })
      .passthrough(),
  ),
});

function stripFence(text: string): string {
  const t = text.trim();
  const m = t.match(/^```[a-zA-Z]*\s*\n?([\s\S]*?)\n?```$/);
  return m ? m[1].trim() : t;
}

function usableNote(note: unknown, learnerText: string): string | null {
  if (typeof note !== "string") return null;
  const n = note.trim();
  if (n === "" || n.length > NOTE_MAX || n.includes("```")) return null;
  if (hasLongOverlap(n, learnerText, OVERLAP_MIN)) return null;
  return n;
}

/**
 * AI の出力を確かめる（純関数）。判定そのもの（id の集まり・fits）が読めないときだけ null。
 * mistakeId・note の問題は直して判定を活かす。
 */
export function parseReflectionText(
  text: string,
  criterionIds: string[],
  candidateIds: string[],
  learnerText: string,
): ParsedVerdict[] | null {
  if (criterionIds.length === 0) return null;
  let json: unknown;
  try {
    json = JSON.parse(stripFence(text));
  } catch {
    return null;
  }
  const parsed = outputSchema.safeParse(json);
  if (!parsed.success) return null;

  const want = new Set(criterionIds);
  const known = parsed.data.criteria.filter(
    (c): c is typeof c & { id: string } => typeof c.id === "string" && want.has(c.id),
  );
  if (known.length !== want.size) return null;
  const byId = new Map(known.map((c) => [c.id, c]));
  if (byId.size !== known.length) return null;

  const candidates = new Set(candidateIds);
  const out: ParsedVerdict[] = [];
  for (const id of criterionIds) {
    const c = byId.get(id);
    if (!c || typeof c.fits !== "boolean") return null;
    const fits = c.fits;
    const mistakeId = typeof c.mistakeId === "string" && candidates.has(c.mistakeId) ? c.mistakeId : null;
    const note = usableNote(c.note, learnerText);
    out.push({
      criterionId: id,
      fits,
      mistakeId,
      note: note ?? (fits ? REFLECTION_FALLBACK_NOTE.ok : REFLECTION_FALLBACK_NOTE.violated),
      noteReplaced: note === null,
    });
  }
  return out;
}
