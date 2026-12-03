import { z } from "zod";

export type FileKind = "html" | "css" | "js";
export type Check =
  | { type: "js_uses"; node: string }
  | { type: "js_not_uses"; node: string }
  | { type: "console_equals"; lines: string[] }
  | { type: "text_includes"; text: string }
  | { type: "html_has"; selector: string; min?: number }
  | { type: "css_has"; property: string; selector?: string }
  | {
      type: "regex";
      target: FileKind | "reflection";
      pattern: string;
      flags?: string;
      violatedWhen: "match" | "no_match";
    }
  | { type: "ai" };
export interface Criterion {
  id: string;
  condition: string;
  deduct: number;
  explain: string;
  check: Check;
}
export interface Assignment {
  id: string;
  title: string;
  day: number;
  order: number;
  points: number;
  statement: string;
  reflectionPrompt: string;
  starter: { html: string; css: string; js: string };
  criteria: Criterion[];
  contentVersion: string;
}

const NODE_NAME = /^[A-Z][A-Za-z]+$/;

const checkSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("js_uses"), node: z.string().regex(NODE_NAME) }).strict(),
  z.object({ type: z.literal("js_not_uses"), node: z.string().regex(NODE_NAME) }).strict(),
  z.object({ type: z.literal("console_equals"), lines: z.array(z.string()) }).strict(),
  z.object({ type: z.literal("text_includes"), text: z.string().min(1) }).strict(),
  z
    .object({
      type: z.literal("html_has"),
      selector: z.string().min(1),
      min: z.number().int().min(1).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("css_has"),
      property: z.string().min(1),
      selector: z.string().min(1).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("regex"),
      target: z.enum(["html", "css", "js", "reflection"]),
      pattern: z.string().min(1),
      flags: z.string().optional(),
      violated_when: z.enum(["match", "no_match"]),
    })
    .strict()
    .superRefine((c, ctx) => {
      try {
        new RegExp(c.pattern, c.flags);
      } catch (e) {
        ctx.addIssue({ code: "custom", message: `正規表現が不正です（${(e as Error).message}）` });
      }
    })
    .transform(({ violated_when, ...rest }) => ({ ...rest, violatedWhen: violated_when })),
  z.object({ type: z.literal("ai") }).strict(),
]);

const criterionSchema = z
  .object({
    id: z.string().min(1),
    condition: z.string().min(1),
    deduct: z.number().int().min(0),
    explain: z.string().min(1),
    check: checkSchema,
  })
  .strict();

/** YAML（snake_case）を検証し、camelCase の Assignment（contentVersion を除く）に変換する。 */
export const assignmentFileSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    title: z.string().min(1),
    day: z.number().int().min(1),
    order: z.number().int().min(0),
    points: z.number().int().min(1),
    statement: z.string().min(1),
    reflection_prompt: z.string().min(1),
    starter: z
      .object({
        html: z.string().default(""),
        css: z.string().default(""),
        js: z.string().default(""),
      })
      .strict(),
    criteria: z.array(criterionSchema).min(1),
  })
  .strict()
  .transform(({ reflection_prompt, ...rest }) => ({ ...rest, reflectionPrompt: reflection_prompt }));
