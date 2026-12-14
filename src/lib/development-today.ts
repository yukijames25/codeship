import { daysRemaining, todayInTokyo } from "@/lib/dates";
import { isAlignRow, splitTableRow } from "@/lib/markdown-table";

/** タスク分解の表の1行。 */
export interface TaskRow {
  /** 何日目か（1 から） */
  day: number;
  todo: string;
  done: string;
}

const HEADER = ["日", "やること", "できたと分かること"] as const;

function isHeader(cells: string[]): boolean {
  return cells.length >= 3 && HEADER.every((h, i) => cells[i].replace(/\*\*/g, "").trim() === h);
}

/** 日の列（「1」「1日目」「Day 1」「１日目」など）から日数を読む。読めなければ null。 */
function parseDay(cell: string): number | null {
  const m = cell
    .normalize("NFKC")
    .replace(/\*\*/g, "")
    .trim()
    .match(/^(?:day\s*)?(\d{1,4})\s*(?:日目|日)?$/i);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 ? n : null;
}

/**
 * タスク分解の本文から `| 日 | やること | できたと分かること |` の表を読む。
 * 見出し行が無ければ null。日が読めない行は飛ばす。表は空行か表でない行で終わる。
 */
export function parseTaskTable(md: string): TaskRow[] | null {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const start = lines.findIndex((l) => {
    const cells = splitTableRow(l);
    return cells !== null && isHeader(cells);
  });
  if (start < 0) return null;

  const rows: TaskRow[] = [];
  for (const line of lines.slice(start + 1)) {
    const cells = splitTableRow(line);
    if (cells === null) break;
    if (isAlignRow(cells)) continue;
    const day = parseDay(cells[0] ?? "");
    if (day === null) continue;
    rows.push({ day, todo: cells[1] ?? "", done: cells[2] ?? "" });
  }
  return rows;
}

/**
 * タスク分解の何日目か。タスク分解を最初に保存した日（日本時間）が 1 日目。
 * 表の「1日目」は実装の最初の日なので、開発期に入った日ではなく、表を書いた日から数える。
 * startedAt が日時として読めなければ NaN（どの行にも当たらない）。
 */
export function developmentDay(startedAt: string, now: Date = new Date()): number {
  const t = Date.parse(startedAt);
  if (!Number.isFinite(t)) return NaN;
  return 1 - daysRemaining(todayInTokyo(new Date(t)), now);
}

/** その日の行。無ければ（表の外の日なら）null。同じ日が2行あれば上の行。 */
export function todayRow(rows: TaskRow[], day: number): TaskRow | null {
  return rows.find((r) => r.day === day) ?? null;
}
