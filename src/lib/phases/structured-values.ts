/**
 * 項目ごとの欄の値（FormValues）を変える純粋な関数。どれも新しいオブジェクトを返し、引数を書きかえない。
 * クライアントで使うので、node:fs を使うものは import しない。
 */
import { isEntryEmpty, type FieldValue, type FormValues, type Part, type RepeatEntry } from "./structured";

export { isEntryEmpty };

function entriesOf(values: FormValues, key: string): RepeatEntry[] {
  const v = values[key];
  return Array.isArray(v) ? (v as RepeatEntry[]) : [];
}

function rowsOf(values: FormValues, key: string): string[][] {
  const v = values[key];
  return Array.isArray(v) ? (v as string[][]) : [];
}

export function setValue(values: FormValues, key: string, value: FieldValue): FormValues {
  return { ...values, [key]: value };
}

export function setRepeatEntry(values: FormValues, key: string, index: number, entry: RepeatEntry): FormValues {
  return { ...values, [key]: entriesOf(values, key).map((e, i) => (i === index ? entry : e)) };
}

/** 空のまとまりを末尾に足す */
export function addRepeatEntry(values: FormValues, key: string, parts: Part[]): FormValues {
  const empty: Record<string, string> = {};
  for (const p of parts) if ("key" in p) empty[p.key] = "";
  return { ...values, [key]: [...entriesOf(values, key), { name: "", values: empty }] };
}

export function removeRepeatEntry(values: FormValues, key: string, index: number): FormValues {
  return { ...values, [key]: entriesOf(values, key).filter((_, i) => i !== index) };
}

/** 最後の行の日が「N日目」なら「N+1日目」、ちがえば ""（表が空なら「1日目」） */
export function nextDayLabel(rows: string[][]): string {
  if (rows.length === 0) return "1日目";
  const m = (rows[rows.length - 1][0] ?? "").normalize("NFKC").trim().match(/^(\d{1,4})日目$/);
  return m ? `${Number(m[1]) + 1}日目` : "";
}

export function addTableRow(values: FormValues, key: string, columns: number): FormValues {
  const rows = rowsOf(values, key);
  const row = Array.from({ length: columns }, (_, c) => (c === 0 ? nextDayLabel(rows) : ""));
  return { ...values, [key]: [...rows, row] };
}

export function removeTableRow(values: FormValues, key: string, index: number): FormValues {
  return { ...values, [key]: rowsOf(values, key).filter((_, i) => i !== index) };
}

export function setTableCell(values: FormValues, key: string, row: number, col: number, value: string): FormValues {
  return {
    ...values,
    [key]: rowsOf(values, key).map((r, i) => (i === row ? r.map((c, j) => (j === col ? value : c)) : r)),
  };
}
