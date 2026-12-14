import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { bodyToFields, emptyValues, fieldsToBody, parseTemplate, TemplateShapeError } from "@/lib/phases/structured";

/** フェーズの順番。タスク分解のあとに実装（/development/project）があり、そのあとが振り返り。 */
export const PHASE_IDS = ["plan", "requirements", "design", "tasks", "retro"] as const;
export type PhaseId = (typeof PHASE_IDS)[number];

/** 実装の前に、順にレビューを受けるフェーズ（nextPhase が歩くのはここまで）。 */
export const PRE_IMPLEMENTATION_PHASES = ["plan", "requirements", "design", "tasks"] as const satisfies readonly PhaseId[];

export function isPhaseId(s: string): s is PhaseId {
  return (PHASE_IDS as readonly string[]).includes(s);
}

export interface PhaseCriterion {
  id: string;
  title: string;
  looks_for: string;
  good_example: string;
  bad_example: string;
}

export interface Phase {
  id: PhaseId;
  order: number;
  title: string;
  purpose: string;
  guide: string;
  template: string;
  criteria: PhaseCriterion[];
}

/** AI レビューに渡す習得範囲。基礎期で学んだこと と、開発期（実装の画面の「作り方の道すじ」）で教わること。 */
export interface LearnedScope {
  basics: string[];
  development: string[];
}

export class PhaseFileError extends Error {
  constructor(
    public filePath: string,
    message: string,
  ) {
    super(`${filePath}: ${message}`);
    this.name = "PhaseFileError";
  }
}

const text = z.string().trim().min(1);

const criterionSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    title: text,
    looks_for: text,
    good_example: text,
    bad_example: text,
  })
  .strict();

const phaseSchema = z
  .object({
    id: z.enum(PHASE_IDS),
    order: z.number().int().min(1),
    title: text,
    purpose: text,
    guide: text,
    template: text,
    criteria: z.array(criterionSchema).min(1),
  })
  .strict();

const scopeSchema = z
  .object({
    basics: z.array(text).min(1),
    development: z.array(text).min(1),
  })
  .strict();

function defaultDir(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "content/phases");
}

function formatIssues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join(".") || "(全体)"}: ${i.message}`).join(" / ");
}

function readYaml(filePath: string): unknown {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (e) {
    throw new PhaseFileError(filePath, `ファイルを読めません（${(e as Error).message}）`);
  }
  try {
    return parse(raw);
  } catch (e) {
    throw new PhaseFileError(filePath, `YAML を読めません（${(e as Error).message}）`);
  }
}

const SCOPE_FILE = "scope.yaml";

/** content/phases の各フェーズ（scope.yaml を除く）を読み、order の順に返す。 */
export function loadAllPhases(dir: string = defaultDir()): Phase[] {
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch (e) {
    throw new PhaseFileError(dir, `フェーズのディレクトリを読めません（${(e as Error).message}）`);
  }
  const files = entries.filter((f) => f.endsWith(".yaml") && f !== SCOPE_FILE).sort();
  const byId = new Map<string, string>();
  const byOrder = new Map<number, string>();
  const list: Phase[] = [];

  for (const file of files) {
    const filePath = path.join(dir, file);
    const result = phaseSchema.safeParse(readYaml(filePath));
    if (!result.success) {
      throw new PhaseFileError(filePath, `形式が正しくありません（${formatIssues(result.error)}）`);
    }
    const phase = result.data;
    if (path.basename(file, ".yaml") !== phase.id) {
      throw new PhaseFileError(filePath, `ファイル名と id が一致しません（id: ${phase.id}）`);
    }
    const prevId = byId.get(phase.id);
    if (prevId) {
      throw new PhaseFileError(filePath, `id「${phase.id}」が ${prevId} と重複しています`);
    }
    const prevOrder = byOrder.get(phase.order);
    if (prevOrder) {
      throw new PhaseFileError(filePath, `order ${phase.order} が ${prevOrder} と重複しています`);
    }
    byId.set(phase.id, filePath);
    byOrder.set(phase.order, filePath);
    list.push(phase);
  }

  return list.sort((a, b) => a.order - b.order);
}

let cache: Phase[] | null = null;

export function getPhase(id: PhaseId): Phase {
  // 開発中は YAML の編集をすぐ反映するため、本番だけキャッシュする。
  const list =
    process.env.NODE_ENV === "production" ? (cache ??= loadAllPhases()) : loadAllPhases();
  const phase = list.find((p) => p.id === id);
  if (!phase) throw new PhaseFileError(defaultDir(), `フェーズ「${id}」がありません`);
  return phase;
}

export function loadLearnedScope(dir: string = defaultDir()): LearnedScope {
  const filePath = path.join(dir, SCOPE_FILE);
  const result = scopeSchema.safeParse(readYaml(filePath));
  if (!result.success) {
    throw new PhaseFileError(filePath, `形式が正しくありません（${formatIssues(result.error)}）`);
  }
  return result.data;
}

const TASK_TABLE_HEADER = /^\|\s*日\s*\|\s*やること\s*\|\s*できたと分かること\s*\|\s*$/;
const TASK_TABLE_SEPARATOR = /^\|(\s*:?-{3,}:?\s*\|){3}\s*$/;

/** フェーズの中身を調べる。エラーメッセージの配列を返す（空なら問題なし）。 */
export function checkPhases(phases: Phase[]): string[] {
  const errors: string[] = [];

  PHASE_IDS.forEach((id, i) => {
    const phase = phases.find((p) => p.id === id);
    if (!phase) {
      errors.push(`フェーズ「${id}」が content/phases にありません`);
    } else if (phase.order !== i + 1) {
      errors.push(`フェーズ「${id}」の order は ${i + 1} にしてください（いまは ${phase.order}）`);
    }
  });

  for (const phase of phases) {
    if (phase.criteria.length < 3) {
      errors.push(`フェーズ「${phase.id}」の基準は3つ以上にしてください（いまは ${phase.criteria.length}）`);
    }
    const seen = new Set<string>();
    for (const c of phase.criteria) {
      if (seen.has(c.id)) errors.push(`フェーズ「${phase.id}」の基準 id「${c.id}」が重複しています`);
      seen.add(c.id);
    }
  }

  // 書く欄は、ひな形から項目ごとの欄を自動で作る（src/lib/phases/structured.ts）。読めない形のひな形はここで止める
  for (const phase of phases) {
    let shape;
    try {
      shape = parseTemplate(phase.template);
    } catch (e) {
      if (!(e instanceof TemplateShapeError)) throw e;
      errors.push(`フェーズ「${phase.id}」のひな形を項目ごとの欄に分けられません（${e.message}）`);
      continue;
    }
    for (const body of [phase.template, fieldsToBody(shape, emptyValues(shape))]) {
      const opened = bodyToFields(shape, body);
      if (!opened.ok) {
        errors.push(`フェーズ「${phase.id}」のひな形が、項目ごとの欄から組み立て直せません（${opened.reason}）`);
        break;
      }
    }
  }

  const tasks = phases.find((p) => p.id === "tasks");
  if (tasks) {
    const lines = tasks.template.replace(/\r\n/g, "\n").split("\n").map((l) => l.trim());
    const header = lines.findIndex((l) => TASK_TABLE_HEADER.test(l));
    if (header < 0 || !TASK_TABLE_SEPARATOR.test(lines[header + 1] ?? "")) {
      errors.push(
        "タスク分解のひな形に、表の見出し行「| 日 | やること | できたと分かること |」と、そのすぐ下の区切り行「|---|---|---|」を入れてください",
      );
    }
  }

  return errors;
}

/** AI レビューの質を測る問題集の1例（content/phases/evals/<phase>.yaml）。 */
export interface PhaseEvalExample {
  id: string;
  note: string;
  remaining_days: number | null;
  previous?: string;
  body: string;
  expected: Record<string, "ok" | "improve">;
}

const evalExampleSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    note: text,
    remaining_days: z.number().int().min(0).nullable(),
    previous: text.optional(),
    body: text,
    expected: z.record(z.string(), z.enum(["ok", "improve"])),
  })
  .strict();

const evalFileSchema = z.object({ examples: z.array(evalExampleSchema) }).strict();

export const EVAL_MIN_EXAMPLES = 8;

/** content/phases/evals/<phase>.yaml をフェーズの数だけ読む。 */
export function loadPhaseEvals(
  dir: string = path.join(defaultDir(), "evals"),
): Record<PhaseId, PhaseEvalExample[]> {
  const out = {} as Record<PhaseId, PhaseEvalExample[]>;
  for (const id of PHASE_IDS) {
    const filePath = path.join(dir, `${id}.yaml`);
    const result = evalFileSchema.safeParse(readYaml(filePath));
    if (!result.success) {
      throw new PhaseFileError(filePath, `形式が正しくありません（${formatIssues(result.error)}）`);
    }
    out[id] = result.data.examples;
  }
  return out;
}

/** 問題集を調べる。エラーメッセージの配列を返す（空なら問題なし）。 */
export function checkPhaseEvals(
  phases: Phase[],
  evals: Record<PhaseId, PhaseEvalExample[]>,
): string[] {
  const errors: string[] = [];
  for (const phase of phases) {
    const examples = evals[phase.id] ?? [];
    const where = `問題集「${phase.id}」`;
    if (examples.length < EVAL_MIN_EXAMPLES) {
      errors.push(
        `${where}の例は${EVAL_MIN_EXAMPLES}件以上にしてください（いまは ${examples.length}件）`,
      );
    }
    const ids = phase.criteria.map((c) => c.id);
    const seen = new Set<string>();
    const verdicts = new Map(ids.map((id) => [id, new Set<string>()]));
    for (const ex of examples) {
      if (seen.has(ex.id)) errors.push(`${where}の例 id「${ex.id}」が重複しています`);
      seen.add(ex.id);
      const keys = Object.keys(ex.expected);
      const missing = ids.filter((id) => !keys.includes(id));
      const extra = keys.filter((k) => !ids.includes(k));
      if (missing.length > 0) {
        errors.push(`${where}の例「${ex.id}」の expected に基準 ${missing.join("・")} がありません`);
      }
      if (extra.length > 0) {
        errors.push(
          `${where}の例「${ex.id}」の expected に、基準にない ${extra.join("・")} があります`,
        );
      }
      for (const [k, v] of Object.entries(ex.expected)) verdicts.get(k)?.add(v);
    }
    for (const [id, set] of verdicts) {
      for (const v of ["ok", "improve"]) {
        if (!set.has(v)) errors.push(`${where}の基準「${id}」に、正解が ${v} の例がありません`);
      }
    }
  }
  return errors;
}
