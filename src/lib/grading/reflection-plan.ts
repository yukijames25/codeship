import {
  REFLECTION_AI_DAILY_LIMIT_ALL,
  REFLECTION_AI_DAILY_LIMIT_PER_USER,
} from "@/config/limits";
import { makeTry, withAiTry } from "./ai-tries";
import type { Judgment } from "./grade";

/** 直前の提出（写す判断に要る 4 つだけ。judgments は jsonb のまま） */
export interface PreviousSubmission {
  id: string;
  contentVersion: string;
  reflection: string;
  judgments: unknown;
}

export type SubmitDecision = {
  kind: "leave" | "rule" | "copied" | "no_key" | "daily_cap" | "reserve" | "needs_counts";
  judgments: Judgment[];
};

export const EMPTY_REFLECTION_NOTE = "考察が書かれていません";

/** まだだれも判定していない ai 基準（pending で by が無い）の id */
function openAiIds(judgments: Judgment[], aiCriterionIds: string[]): string[] {
  const ids = new Set(aiCriterionIds);
  return judgments
    .filter((j) => ids.has(j.criterionId) && j.status === "pending" && j.by === undefined)
    .map((j) => j.criterionId);
}

function isBlank(reflection: string): boolean {
  // trim は全角空白（U+3000）も消す
  return reflection.trim() === "";
}

/** 空白だけの考察なら ai 基準を rule の ✗ にする（AI も DB も要らない純関数）。空でなければ judgments をそのまま返す。handle とシミュレータの両方で使う */
export function ruleForEmptyReflection(
  judgments: Judgment[],
  aiCriterionIds: string[],
  reflection: string,
): Judgment[] {
  if (!isBlank(reflection)) return judgments;
  const targets = new Set(openAiIds(judgments, aiCriterionIds));
  if (targets.size === 0) return judgments;
  return judgments.map((j) =>
    targets.has(j.criterionId) ? { ...j, status: "violated", by: "rule", note: EMPTY_REFLECTION_NOTE } : j,
  );
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** 写すのに要るフィールドだけを、前の提出の 1 要素から確かめて取り出す。写せなければ null */
function copyableFrom(prev: unknown, criterionId: string): Partial<Judgment> | null {
  if (!Array.isArray(prev)) return null;
  const p = prev.find((v) => isObject(v) && v.criterionId === criterionId);
  if (!isObject(p) || p.by !== "ai") return null;
  if (p.status !== "ok" && p.status !== "violated") return null;
  const out: Partial<Judgment> = { status: p.status };
  if (typeof p.note === "string") out.note = p.note;
  if (typeof p.aiMistakeId === "string") out.aiMistakeId = p.aiMistakeId;
  if (p.aiUnknown === true) out.aiUnknown = true;
  if (typeof p.aiModel === "string") out.aiModel = p.aiModel;
  if (p.aiNoteReplaced === true) out.aiNoteReplaced = true;
  return out;
}

/**
 * 前の提出の AI の判定を写す（設計書 §8.3 の 2）。考察と content_version が一字一句同じで、
 * 対象の ai 基準すべてに前の by: "ai" の ✓／✗ があるときだけ。写せなければ null
 */
function copyFromPrevious(
  judgments: Judgment[],
  ids: string[],
  reflection: string,
  contentVersion: string,
  previous: PreviousSubmission | null,
): Judgment[] | null {
  if (previous === null) return null;
  if (previous.contentVersion !== contentVersion || previous.reflection !== reflection) return null;
  const copies = new Map<string, Partial<Judgment>>();
  for (const id of ids) {
    const c = copyableFrom(previous.judgments, id);
    if (c === null) return null;
    copies.set(id, c);
  }
  return judgments.map((j) => {
    const c = copies.get(j.criterionId);
    if (c === undefined) return j;
    return { ...j, ...c, by: "ai", aiCopiedFrom: previous.id, aiTries: [] };
  });
}

/**
 * 提出のとき、考察の ai 基準をどう扱うかを決める（設計書 §8.3。純関数）。
 * 写す確かめを counts より前に置くので、考察が同じ再提出では全員分の読み取りをしない。
 */
export function decideReflectionAtSubmit(input: {
  judgments: Judgment[];
  aiCriterionIds: string[];
  reflection: string;
  contentVersion: string;
  previous: PreviousSubmission | null;
  /** handle が AI の 3 つの deps（gradeReflection・hasAiKey・countReflectionAiToday）をすべて持つか */
  canGrade: boolean;
  hasKey: boolean;
  /** undefined = まだ読んでいない（needs_counts を返す）。null = 読めなかった（leave）。 */
  counts?: { mine: number; all: number } | null;
  now: Date;
}): SubmitDecision {
  const { judgments, aiCriterionIds, reflection, now } = input;
  const ids = openAiIds(judgments, aiCriterionIds);
  if (ids.length === 0) return { kind: "leave", judgments };
  if (isBlank(reflection)) {
    return { kind: "rule", judgments: ruleForEmptyReflection(judgments, aiCriterionIds, reflection) };
  }
  const copied = copyFromPrevious(judgments, ids, reflection, input.contentVersion, input.previous);
  if (copied !== null) return { kind: "copied", judgments: copied };
  if (!input.canGrade) return { kind: "leave", judgments };
  if (!input.hasKey) return { kind: "no_key", judgments: withAiTry(judgments, ids, makeTry(now, "no_key")) };
  if (input.counts === undefined) return { kind: "needs_counts", judgments };
  if (input.counts === null) return { kind: "leave", judgments };
  const { mine, all } = input.counts;
  if (mine >= REFLECTION_AI_DAILY_LIMIT_PER_USER || all >= REFLECTION_AI_DAILY_LIMIT_ALL) {
    return { kind: "daily_cap", judgments: withAiTry(judgments, ids, makeTry(now, "daily_cap")) };
  }
  return { kind: "reserve", judgments: withAiTry(judgments, ids, makeTry(now, "running")) };
}
