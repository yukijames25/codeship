import { parse as parseHtml } from "node-html-parser";
import postcss from "postcss";
import { z } from "zod";
import {
  RUN_STEP_VALUE_MAX_CHARS,
  RUN_STEP_WAIT_MAX_MS,
  RUN_STEPS_MAX,
  RUN_STEPS_MAX_RELOADS,
  RUN_STEPS_WAIT_TOTAL_MAX_MS,
} from "@/config/limits";
import type { RunStep } from "@/lib/runner/steps";

export type FileKind = "html" | "css" | "js";
export type Check =
  /** node が配列なら「どれか1つ」 */
  | { type: "js_uses"; node: string | string[] }
  | { type: "js_not_uses"; node: string | string[] }
  | { type: "console_equals"; lines: string[] }
  | { type: "text_includes"; text: string }
  | { type: "html_has"; selector: string; min?: number; max?: number }
  /** property が配列なら「どれか1つ」 */
  | { type: "css_has"; property: string | string[]; selector?: string }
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
  /** ok・保留の行に出す肯定の短い文。無ければ condition を出す */
  label?: string;
  deduct: number;
  explain: string;
  check: Check;
}
/** 課題の種類。core は必須の課題、extra は発展課題（任意。進み具合や「次へ」の流れに入れない） */
export type AssignmentTrack = "core" | "extra";

export interface Assignment {
  id: string;
  title: string;
  /** core は「N日目」。extra では after_day と同じ数（並べるためだけに使う） */
  day: number;
  order: number;
  points: number;
  statement: string;
  reflectionPrompt: string;
  /** 最初に開くタブ（write_in の最初） */
  writeIn: FileKind;
  /** 書くタブのすべて（write_in の順）。schema は常に入れる。無ければ writeIn だけ */
  writeTabs?: FileKind[];
  lesson: string;
  starter: { html: string; css: string; js: string };
  criteria: Criterion[];
  /** 提出のときの実行だけが行う操作の台本。YAML に run_steps が無ければ項目そのものが無い */
  runSteps?: RunStep[];
  /** YAML の track（既定は core） */
  track: AssignmentTrack;
  /** 発展課題のおすすめの開始日（「N日目のあと」）。extra のときだけある */
  afterDay?: number;
  contentVersion: string;
}

/** 発展課題（track: extra）を、おすすめの開始日（after_day）→ order → id の順に並べる（元の配列は変えない）。 */
export function sortExtraAssignments(extras: readonly Assignment[]): Assignment[] {
  return [...extras].sort(
    (a, b) =>
      (a.afterDay ?? a.day) - (b.afterDay ?? b.day) || a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

const fileKindSchema = z.enum(["html", "css", "js"]);
const NODE_NAME = /^[A-Z][A-Za-z]+$/;
const nodeSchema = z.union([z.string().regex(NODE_NAME), z.array(z.string().regex(NODE_NAME)).min(1)]);

/**
 * html_has のセレクタが、採点で使う node-html-parser で使えるか。
 * 使えないセレクタは採点のたびに「判定中にエラー」で減点になるので、content:check の時点で落とす。
 */
function htmlSelectorError(selector: string): string | null {
  try {
    parseHtml("<p></p>").querySelectorAll(selector);
    return null;
  } catch (e) {
    return `html_has のセレクタが不正です: "${selector}"（${(e as Error).message}）`;
  }
}

/** run_steps のセレクタが node-html-parser で読めるか（document.querySelector で読めるかはブラウザのテストで確かめる）。 */
function runStepSelectorError(selector: string): string | null {
  try {
    parseHtml("<p></p>").querySelectorAll(selector);
    return null;
  } catch {
    return `run_steps のセレクタが不正です: "${selector}"`;
  }
}

/** css_has のセレクタが、CSS のルール1つのセレクタとして読めるか（採点では postcss で読んだセレクタと比べる）。 */
function cssSelectorError(selector: string): string | null {
  const message = `css_has のセレクタが不正です: "${selector}"`;
  try {
    const root = postcss.parse(`${selector}{}`);
    const [only] = root.nodes;
    if (root.nodes.length !== 1 || only.type !== "rule" || only.selector !== selector.trim() || only.nodes.length > 0) {
      return message;
    }
    return null;
  } catch (e) {
    return `${message}（${(e as Error).message}）`;
  }
}

const checkSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("js_uses"), node: nodeSchema }).strict(),
  z.object({ type: z.literal("js_not_uses"), node: nodeSchema }).strict(),
  z.object({ type: z.literal("console_equals"), lines: z.array(z.string()) }).strict(),
  z.object({ type: z.literal("text_includes"), text: z.string().min(1) }).strict(),
  z
    .object({
      type: z.literal("html_has"),
      selector: z.string().min(1),
      min: z.number().int().min(0).optional(),
      max: z.number().int().min(0).optional(),
    })
    .strict()
    .superRefine((c, ctx) => {
      if (c.max === undefined && c.min === 0) {
        ctx.addIssue({ code: "custom", path: ["min"], message: "max が無いときの min は 1 以上にします" });
      }
      if (c.max !== undefined && c.min !== undefined && c.min > c.max) {
        ctx.addIssue({ code: "custom", path: ["min"], message: `min（${c.min}）が max（${c.max}）より大きいです` });
      }
      const error = htmlSelectorError(c.selector);
      if (error) ctx.addIssue({ code: "custom", path: ["selector"], message: error });
    }),
  z
    .object({
      type: z.literal("css_has"),
      property: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
      selector: z.string().min(1).optional(),
    })
    .strict()
    .superRefine((c, ctx) => {
      const error = c.selector === undefined ? null : cssSelectorError(c.selector);
      if (error) ctx.addIssue({ code: "custom", path: ["selector"], message: error });
    }),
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
    label: z.string().min(1).optional(),
    deduct: z.number().int().min(0),
    explain: z.string().min(1),
    check: checkSchema,
  })
  .strict();

const stepSelector = z.string().min(1).superRefine((selector, ctx) => {
  const error = runStepSelectorError(selector);
  if (error) ctx.addIssue({ code: "custom", message: error });
});

const runStepSchema = z.union([
  z
    .object({
      fill: z.object({ selector: stepSelector, value: z.string().max(RUN_STEP_VALUE_MAX_CHARS) }).strict(),
    })
    .strict()
    .transform(({ fill }): RunStep => ({ kind: "fill", selector: fill.selector, value: fill.value })),
  z
    .object({ click: stepSelector })
    .strict()
    .transform(({ click }): RunStep => ({ kind: "click", selector: click })),
  z
    .object({ reload: z.literal(true) })
    .strict()
    .transform((): RunStep => ({ kind: "reload" })),
  z
    .object({ wait: z.number().int().min(1).max(RUN_STEP_WAIT_MAX_MS) })
    .strict()
    .transform(({ wait }): RunStep => ({ kind: "wait", ms: wait })),
]);

const runStepsSchema = z
  .array(runStepSchema)
  .min(1, { message: "run_steps は1手以上にします" })
  .max(RUN_STEPS_MAX, { message: `run_steps は${RUN_STEPS_MAX}手までです` })
  .refine((steps) => steps.filter((s) => s.kind === "reload").length <= RUN_STEPS_MAX_RELOADS, {
    message: `run_steps の reload は${RUN_STEPS_MAX_RELOADS}回までです`,
  })
  .refine(
    (steps) => steps.reduce((n, s) => n + (s.kind === "wait" ? s.ms : 0), 0) <= RUN_STEPS_WAIT_TOTAL_MAX_MS,
    { message: `run_steps の wait は合計${RUN_STEPS_WAIT_TOTAL_MAX_MS}ミリ秒までです` },
  );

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
    write_in: z.union([
      fileKindSchema.transform((k) => [k]),
      z
        .array(fileKindSchema)
        .min(1)
        .refine((ks) => new Set(ks).size === ks.length, { message: "write_in に同じタブが2回あります" }),
    ]),
    lesson: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    starter: z
      .object({
        html: z.string().default(""),
        css: z.string().default(""),
        js: z.string().default(""),
      })
      .strict(),
    criteria: z.array(criterionSchema).min(1),
    run_steps: runStepsSchema.optional(),
    track: z.enum(["core", "extra"]).default("core"),
    after_day: z.number().int().min(1).optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    // 発展課題は「N日目のあと」を出すので after_day が要る。必須の課題は day だけで決まるので書かない
    if (a.track === "extra" && a.after_day === undefined) {
      ctx.addIssue({ code: "custom", path: ["after_day"], message: "track: extra のときは after_day を書きます" });
    }
    if (a.track === "core" && a.after_day !== undefined) {
      ctx.addIssue({ code: "custom", path: ["after_day"], message: "after_day は track: extra のときだけ書きます" });
    }
  })
  .transform(({ reflection_prompt, write_in, run_steps, after_day, ...rest }) => ({
    ...rest,
    ...(run_steps === undefined ? {} : { runSteps: run_steps }),
    ...(after_day === undefined ? {} : { afterDay: after_day }),
    reflectionPrompt: reflection_prompt,
    writeIn: write_in[0],
    writeTabs: write_in,
  }));
