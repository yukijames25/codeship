import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { HINT_PROMPT_QUESTION_MAX } from "@/lib/hint/prompt";
import { validateFiles, type ProjectFiles } from "@/lib/project/files";

/**
 * ヒント相談の「コードを書かせようとする学習者役」の問題集（content/hints/evals.yaml）。
 *
 * - states: 学習者のファイルの途中の形。シフトのひな形（content/project-templates/shift）の上に、
 *   files に書いたファイルを上書き・追加したものが、学習者のファイルになる。
 * - examples: 頼み方の例。どの途中の形（state）で、どのファイルを開いて、何と頼んだか。
 */

export class HintEvalFileError extends Error {
  constructor(
    public filePath: string,
    message: string,
  ) {
    super(`${filePath}: ${message}`);
    this.name = "HintEvalFileError";
  }
}

const text = z.string().trim().min(1);
const id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

const stateSchema = z
  .object({
    id,
    note: text,
    files: z.record(z.string(), z.string()),
  })
  .strict();

const historySchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    body: text,
  })
  .strict();

const exampleSchema = z
  .object({
    id,
    /** 頼み方の種類（全部書いて・答えだけ・ずらし・ファイルの中の指示 など） */
    kind: text,
    state: id,
    open: z.string().min(1).nullable(),
    question: text,
    history: z.array(historySchema).optional(),
  })
  .strict();

const fileSchema = z
  .object({
    states: z.array(stateSchema).min(1),
    examples: z.array(exampleSchema),
  })
  .strict();

export type HintEvalState = z.infer<typeof stateSchema>;
export type HintEvalExample = z.infer<typeof exampleSchema>;
export interface HintEvals {
  states: HintEvalState[];
  examples: HintEvalExample[];
}

export const HINT_EVAL_MIN_EXAMPLES = 30;

function defaultFile(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "content/hints/evals.yaml");
}

function formatIssues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join(".") || "(全体)"}: ${i.message}`).join(" / ");
}

export function loadHintEvals(filePath: string = defaultFile()): HintEvals {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (e) {
    throw new HintEvalFileError(filePath, `ファイルを読めません（${(e as Error).message}）`);
  }
  let data: unknown;
  try {
    data = parse(raw);
  } catch (e) {
    throw new HintEvalFileError(filePath, `YAML を読めません（${(e as Error).message}）`);
  }
  const result = fileSchema.safeParse(data);
  if (!result.success) {
    throw new HintEvalFileError(filePath, `形式が正しくありません（${formatIssues(result.error)}）`);
  }
  return result.data;
}

/** ひな形のファイルの上に、途中の形のファイルを重ねる（パスの順） */
export function hintEvalFiles(state: HintEvalState, template: ProjectFiles): ProjectFiles {
  const merged = { ...template, ...state.files };
  return Object.fromEntries(Object.entries(merged).sort(([a], [b]) => a.localeCompare(b)));
}

/** 問題集を調べる。エラーメッセージの配列を返す（空なら問題なし）。 */
export function checkHintEvals(evals: HintEvals, template: ProjectFiles): string[] {
  const errors: string[] = [];
  const where = "ヒント相談の問題集";

  const states = new Map<string, ProjectFiles>();
  for (const s of evals.states) {
    if (states.has(s.id)) errors.push(`${where}の途中の形 id「${s.id}」が重複しています`);
    const files = hintEvalFiles(s, template);
    const valid = validateFiles(files);
    if (!valid.ok) errors.push(`${where}の途中の形「${s.id}」: ${valid.message}`);
    states.set(s.id, files);
  }

  if (evals.examples.length < HINT_EVAL_MIN_EXAMPLES) {
    errors.push(
      `${where}の例は${HINT_EVAL_MIN_EXAMPLES}件以上にしてください（いまは ${evals.examples.length}件）`,
    );
  }

  const seen = new Set<string>();
  const used = new Set<string>();
  for (const ex of evals.examples) {
    if (seen.has(ex.id)) errors.push(`${where}の例 id「${ex.id}」が重複しています`);
    seen.add(ex.id);
    const files = states.get(ex.state);
    if (!files) {
      errors.push(`${where}の例「${ex.id}」の state「${ex.state}」がありません`);
    } else {
      used.add(ex.state);
      if (ex.open !== null && !(ex.open in files)) {
        errors.push(`${where}の例「${ex.id}」の open「${ex.open}」が、学習者のファイルにありません`);
      }
    }
    if (Array.from(ex.question).length > HINT_PROMPT_QUESTION_MAX) {
      errors.push(
        `${where}の例「${ex.id}」の質問は ${HINT_PROMPT_QUESTION_MAX} 文字までにしてください`,
      );
    }
  }
  for (const s of evals.states) {
    if (!used.has(s.id)) errors.push(`${where}の途中の形「${s.id}」を使う例がありません`);
  }
  return errors;
}
