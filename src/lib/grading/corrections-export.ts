/**
 * メンターが AI の判定を直した記録（訂正）と、同じだった記録（確認）を、課題ごとに取り出す。
 * scripts/export-corrections.ts（npm run grading:export-corrections）が使う。DB には触れない純粋な関数だけ。
 *
 * 学習者がだれかは出さない（user_id・名前・メールは受け取らない）。提出は id の先頭 8 文字だけで示す。
 */
import { todayInTokyo } from "@/lib/dates";
import { toJudgment } from "@/lib/submissions/history";

/** submissions から読む列（user_id は読まない） */
export const CORRECTION_COLUMNS = "id, assignment_id, created_at, html, css, js, reflection, judgments";

export interface CorrectionSourceRow {
  id: string;
  assignment_id: string;
  created_at: string;
  html: string | null;
  css: string | null;
  js: string | null;
  reflection: string | null;
  judgments: unknown;
}

export interface Correction {
  /** 提出 id の先頭 8 文字 */
  submission: string;
  createdAt: string;
  criterionId: string;
  aiVerdict: "ok" | "violated";
  mentorVerdict: string;
  mentorNote?: string;
  /** メンターが直す前の AI のひとこと */
  aiNote?: string;
  reflection: string;
  html: string;
  css: string;
  js: string;
}

export interface AssignmentCorrections {
  assignmentId: string;
  /** AI の判定とメンターの判定が違ったもの（AI が間違えた） */
  corrections: Correction[];
  /** AI の判定とメンターの判定が同じだったものの数 */
  confirmations: number;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * 行から、by が mentor で aiVerdict がある判定だけを取り出し、課題ごとに訂正と確認に分ける。
 * 並びは課題 id の順、訂正は提出の日時・id・基準 id の順（何度動かしても同じ出力になる）。
 */
export function extractCorrections(rows: readonly CorrectionSourceRow[]): AssignmentCorrections[] {
  const groups = new Map<string, AssignmentCorrections>();
  for (const row of rows) {
    if (!Array.isArray(row.judgments)) continue;
    for (const raw of row.judgments) {
      const j = toJudgment(raw);
      if (!j || j.by !== "mentor" || j.aiVerdict === undefined) continue;
      let g = groups.get(row.assignment_id);
      if (!g) {
        g = { assignmentId: row.assignment_id, corrections: [], confirmations: 0 };
        groups.set(row.assignment_id, g);
      }
      if (j.aiVerdict === j.status) {
        g.confirmations++;
        continue;
      }
      g.corrections.push({
        submission: row.id.slice(0, 8),
        createdAt: row.created_at,
        criterionId: j.criterionId,
        aiVerdict: j.aiVerdict,
        mentorVerdict: j.status,
        ...(j.mentorNote ? { mentorNote: j.mentorNote } : {}),
        ...(j.aiNote ? { aiNote: j.aiNote } : {}),
        reflection: row.reflection ?? "",
        html: row.html ?? "",
        css: row.css ?? "",
        js: row.js ?? "",
      });
    }
  }
  const out = [...groups.values()].sort((a, b) => cmp(a.assignmentId, b.assignmentId));
  for (const g of out) {
    g.corrections.sort(
      (a, b) => cmp(a.createdAt, b.createdAt) || cmp(a.submission, b.submission) || cmp(a.criterionId, b.criterionId),
    );
  }
  return out;
}

export interface FormatOptions {
  /** 考察の最大の文字数（既定 600） */
  reflectionMax?: number;
  /** html・css・js それぞれの最大の文字数（既定 1500） */
  codeMax?: number;
}

/** 長すぎる文字列を切る。切ったら、残りの文字数を書き足す */
export function truncateText(s: string, max: number): string {
  const chars = [...s];
  if (chars.length <= max) return s;
  return `${chars.slice(0, max).join("")}\n…（あと ${chars.length - max} 文字）`;
}

/** 中身の ``` で閉じてしまわないよう、中身より長いバッククォートで囲む */
function fence(lang: string, body: string): string {
  const longest = Math.max(0, ...(body.match(/`+/g) ?? []).map((m) => m.length));
  const ticks = "`".repeat(Math.max(3, longest + 1));
  return `${ticks}${lang}\n${body.replace(/\n$/, "")}\n${ticks}`;
}

const verdictLabel = (v: string) => (v === "ok" ? "✓（ok）" : v === "violated" ? "✗（violated）" : v);

/** 課題ごとの訂正と確認を Markdown にする */
export function formatCorrectionsMarkdown(groups: readonly AssignmentCorrections[], opts: FormatOptions = {}): string {
  const reflectionMax = opts.reflectionMax ?? 600;
  const codeMax = opts.codeMax ?? 1500;
  const lines: string[] = ["# メンターによる AI 判定の訂正", ""];
  if (groups.length === 0) {
    lines.push("メンターが AI の判定を確かめた記録はまだありません。", "");
    return lines.join("\n");
  }
  const totalCorrections = groups.reduce((n, g) => n + g.corrections.length, 0);
  const totalConfirmations = groups.reduce((n, g) => n + g.confirmations, 0);
  lines.push(`訂正 ${totalCorrections} 件、確認 ${totalConfirmations} 件（${groups.length} 課題）`, "");
  for (const g of groups) {
    lines.push(`## ${g.assignmentId}`, "");
    lines.push(`- 訂正（AI が間違えた）: ${g.corrections.length} 件`);
    lines.push(`- 確認（AI と同じ）: ${g.confirmations} 件`, "");
    for (const c of g.corrections) {
      lines.push(`### ${c.submission} / ${c.criterionId}`, "");
      // 時刻まで出すと、考察とあわせてだれの提出か分かりやすくなるので、日付（日本時間）だけにする
      lines.push(`- 提出日: ${todayInTokyo(new Date(c.createdAt))}`);
      lines.push(`- AI: ${verdictLabel(c.aiVerdict)} → メンター: ${verdictLabel(c.mentorVerdict)}`);
      if (c.mentorNote) lines.push(`- メンターのひとこと: ${c.mentorNote.replace(/\s*\n\s*/g, " ")}`);
      if (c.aiNote) lines.push(`- AI のひとこと（直す前）: ${c.aiNote.replace(/\s*\n\s*/g, " ")}`);
      lines.push("");
      lines.push("考察:", "", fence("text", c.reflection === "" ? "（空）" : truncateText(c.reflection, reflectionMax)), "");
      for (const [lang, body] of [
        ["html", c.html],
        ["css", c.css],
        ["js", c.js],
      ] as const) {
        if (body.trim() === "") continue;
        lines.push(`${lang}:`, "", fence(lang, truncateText(body, codeMax)), "");
      }
    }
  }
  return lines.join("\n");
}
