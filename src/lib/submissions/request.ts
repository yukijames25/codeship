import { z } from "zod";
import {
  MAX_DOM_CSS_DECLS,
  MAX_DOM_PROPERTY_CHARS,
  MAX_DOM_SELECTOR_CHARS,
  MAX_DOM_SELECTORS,
  MAX_DOM_VALUE_CHARS,
  MAX_FILE_CHARS,
  MAX_REFLECTION_CHARS,
} from "@/config/limits";
import type { RunResult } from "@/lib/runner/srcdoc";

export interface SubmissionRequest {
  assignmentId: string;
  html: string;
  css: string;
  js: string;
  reflection: string;
  run: RunResult;
}

/** 実行結果の上限（iframe 側の収集と同じ値）。超えた分は切り捨てる（エラーにしない） */
const MAX_RUN_ENTRIES = 200;
const MAX_RUN_ENTRY_CHARS = 1000;
const MAX_BODY_TEXT_CHARS = 20_000;

/** 件数を先に切ってから（大きな配列を全部検証しないように）、各行を文字数で切る */
const runLines = z.preprocess(
  (v) => (Array.isArray(v) ? v.slice(0, MAX_RUN_ENTRIES) : v),
  z.array(z.string().transform((s) => s.slice(0, MAX_RUN_ENTRY_CHARS))),
);

/** 配列の件数を先に切ってから、各要素を検証する */
const firstN = <T extends z.ZodType>(max: number, item: T) =>
  z.preprocess((v) => (Array.isArray(v) ? v.slice(0, max) : v), z.array(item));

const domSelector = z.string().max(MAX_DOM_SELECTOR_CHARS);

/** ブラウザが読んだ HTML と CSS の事実。古い画面からの提出には無いので任意 */
const domSchema = z.object({
  selectorCounts: firstN(MAX_DOM_SELECTORS, z.object({ selector: domSelector, count: z.number().int().nonnegative() })),
  cssDecls: firstN(
    MAX_DOM_CSS_DECLS,
    z.object({
      selector: domSelector.nullable(),
      property: z.string().max(MAX_DOM_PROPERTY_CHARS),
      value: z.string().transform((s) => s.slice(0, MAX_DOM_VALUE_CHARS)),
    }),
  ),
});

const runResultSchema = z.object({
  logs: runLines,
  errors: runLines,
  bodyText: z.string().transform((s) => s.slice(0, MAX_BODY_TEXT_CHARS)),
  timedOut: z.boolean(),
  dom: domSchema.optional(),
});

const fileSchema = z.string().max(MAX_FILE_CHARS);

/**
 * 提出の本文。知らない項目（userId など）は取り除く（z.object の既定）。
 * ファイルと考察の文字数オーバーは通さない。
 */
export const submissionRequestSchema: z.ZodType<SubmissionRequest> = z.object({
  assignmentId: z.string().min(1).max(200),
  html: fileSchema,
  css: fileSchema,
  js: fileSchema,
  reflection: z.string().max(MAX_REFLECTION_CHARS),
  run: runResultSchema,
});
