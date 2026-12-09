import { z } from "zod";

export const reviewResultSchema = z.object({
  criteria: z.array(
    z
      .object({
        id: z.string(),
        verdict: z.enum(["ok", "improve"]),
        reason: z.string(),
        question: z.string().optional(),
      })
      .refine((c) => c.verdict !== "improve" || (c.question ?? "").trim() !== "", {
        message: "improve には question が必要です",
        path: ["question"],
      }),
  ),
  summary: z.string(),
});

export type ReviewResult = z.infer<typeof reviewResultSchema>;

function squash(s: string): string {
  return s.replace(/\s+/g, "");
}

export function hasLongOverlap(output: string, body: string, minLen = 30): boolean {
  const o = squash(output);
  const b = squash(body);
  if (b.length < minLen) return false;
  for (let i = 0; i + minLen <= b.length; i++) {
    if (o.includes(b.slice(i, i + minLen))) return true;
  }
  return false;
}

function stripFence(text: string): string {
  const t = text.trim();
  const m = t.match(/^```[a-zA-Z]*\s*\n?([\s\S]*?)\n?```$/);
  return m ? m[1].trim() : t;
}

export function parseReviewText(
  text: string,
  criterionIds: string[],
  body: string,
): ReviewResult | null {
  let json: unknown;
  try {
    json = JSON.parse(stripFence(text));
  } catch {
    return null;
  }
  const parsed = reviewResultSchema.safeParse(json);
  if (!parsed.success) return null;
  const result = parsed.data;

  const got = result.criteria.map((c) => c.id);
  if (got.length !== criterionIds.length) return null;
  const want = new Set(criterionIds);
  if (new Set(got).size !== got.length || !got.every((id) => want.has(id))) return null;

  const output = [
    result.summary,
    ...result.criteria.flatMap((c) => [c.reason, c.question ?? ""]),
  ].join("\n");
  if (hasLongOverlap(output, body)) return null;

  return result;
}
