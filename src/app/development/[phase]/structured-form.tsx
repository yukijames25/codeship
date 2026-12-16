"use client";

import { useEffect, useId, useRef } from "react";
import {
  blankAriaLabel,
  blankRows,
  daysNote,
  headingKey,
  isDaysRows,
  isListItem,
  isEntryEmpty,
  type Container,
  type FormValues,
  type Part,
  type RepeatEntry,
  type RepeatGroup,
  type Section,
  type TemplateShape,
} from "@/lib/phases/structured";
import {
  addRepeatEntry,
  addTableRow,
  removeRepeatEntry,
  removeTableRow,
  setRepeatEntry,
  setTableCell,
  setValue,
} from "@/lib/phases/structured-values";

export const LIST_HELP = "1行に1つ書きます。行の頭の「-」は要りません";
/** 「1 行に 1 つ」を書く項目（isListItem）の欄の説明。2 行以上は行ごとに箇条書きになる（F4 の D9・D11）。文で書く項目には出さない */
export const ITEM_HELP = "いくつかあるときは、1行に1つ書きます。行の頭の「-」は要りません";
export const ORDERED_LIST_HELP = "1行に1つ書きます。番号は自動でつきます";
export const REMOVE_CONFIRM = "この欄に書いた文も消えます。消しますか？";

const FIELD = "field block w-full min-w-0";

function defaultConfirm(message: string): boolean {
  return typeof window === "undefined" ? false : window.confirm(message);
}

/** 表の行に、ひな形の頭の言葉（「試作:」など）より多い文があるか */
function rowHasText(row: string[]): boolean {
  return row.slice(1).some((cell) => {
    const t = cell.trim();
    return t !== "" && !/^\S+[:：]$/.test(t);
  });
}

/** 表の行を消す。文のある行は確かめてから。やめたら null */
export function removeRowWithConfirm(
  values: FormValues,
  key: string,
  index: number,
  confirm: (message: string) => boolean,
): FormValues | null {
  const row = (values[key] as string[][] | undefined)?.[index];
  if (row && rowHasText(row) && !confirm(REMOVE_CONFIRM)) return null;
  return removeTableRow(values, key, index);
}

/** まとまりを消す。文のあるまとまりは確かめてから。やめたら null */
export function removeEntryWithConfirm(
  values: FormValues,
  key: string,
  index: number,
  confirm: (message: string) => boolean,
): FormValues | null {
  const entry = (values[key] as RepeatEntry[] | undefined)?.[index];
  if (entry && !isEntryEmpty(entry) && !confirm(REMOVE_CONFIRM)) return null;
  return removeRepeatEntry(values, key, index);
}

function listHelp(part: Extract<Part, { kind: "list" }>): string {
  const base = part.ordered ? ORDERED_LIST_HELP : LIST_HELP;
  return part.example ? `${base}。例の形: ${part.example}` : base;
}

/** 部品の欄のラベルと説明（説明は placeholder にも出す。ラベルと同じ文は重ねない） */
function describe(part: Part, fallbackLabel: string): { label: string; help: string | null; placeholder: string | null } {
  switch (part.kind) {
    case "text":
      return part.hint ? { label: part.hint, help: null, placeholder: null } : { label: fallbackLabel, help: null, placeholder: null };
    case "item":
      return { label: part.label, help: isListItem(part.label) ? ITEM_HELP : null, placeholder: null };
    case "list":
      return { label: part.label ?? fallbackLabel, help: listHelp(part), placeholder: null };
    default:
      return { label: fallbackLabel, help: null, placeholder: null };
  }
}

function rowsFor(part: Part): number {
  return part.kind === "item" ? 2 : 4;
}

/** 欄を 1 つだけ持つ入れ物か（fieldset を使わず、見出しをラベルにする） */
function singleField(container: Container, extra: boolean): Part | null {
  if (extra) return null;
  const fields = container.parts.filter((p) => p.kind !== "fixed");
  if (fields.length !== 1 || container.parts.length !== 1) return null;
  const [part] = fields;
  return part.kind === "text" || part.kind === "item" || part.kind === "list" ? part : null;
}

export interface StructuredFormProps {
  shape: TemplateShape;
  values: FormValues;
  onChange: (values: FormValues) => void;
  /** まとめを消す前の確かめ（テストで差しかえる）。既定は window.confirm */
  confirmRemove?: (message: string) => boolean;
}

/** 項目ごとの欄（見た目だけ。値と変更の関数を受け取る。持つのは focus の移動だけ） */
export function StructuredForm({ shape, values, onChange, confirmRemove = defaultConfirm }: StructuredFormProps) {
  const uid = useId();
  const idOf = (key: string) => `${uid}-${key.replace(/\./g, "-")}`;
  // 足す・消すのあとに focus を移す欄の id（描画のあとで移す）
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    if (pendingFocus.current === null) return;
    document.getElementById(pendingFocus.current)?.focus();
    pendingFocus.current = null;
  });

  // 表の行・まとまりの React の key。消したあとに下の行の欄がずれないように、位置ではなく行ごとの印を使う
  // （本文には入れない。画面の中だけ）
  const rowKeys = useRef(new Map<string, number[]>());
  const nextRowKey = useRef(0);
  function keysFor(key: string, length: number): number[] {
    const keys = (rowKeys.current.get(key) ?? []).slice(0, length);
    while (keys.length < length) keys.push(nextRowKey.current++);
    rowKeys.current.set(key, keys);
    return keys;
  }
  function forgetKey(key: string, index: number) {
    rowKeys.current.get(key)?.splice(index, 1);
  }

  const text = (key: string) => (typeof values[key] === "string" ? (values[key] as string) : "");

  /** 文・項目・一覧の textarea（ラベルは上） */
  function textField(
    part: Part & { key: string },
    id: string,
    value: string,
    set: (v: string) => void,
    info: { label: string; help: string | null; placeholder: string | null },
    heading = false,
  ) {
    const helpId = `${id}-help`;
    return (
      <div key={id} className="space-y-1">
        {/* 節の見出しをラベルにするときは、ほかの節の legend と同じ太さにする */}
        <label htmlFor={id} className={`field-label block ${heading ? "font-bold" : ""}`}>
          {info.label}
        </label>
        {info.help && (
          <p id={helpId} className="meta">
            {info.help}
          </p>
        )}
        <textarea
          id={id}
          value={value}
          rows={rowsFor(part)}
          placeholder={info.placeholder ?? undefined}
          aria-describedby={info.help ? helpId : undefined}
          onChange={(e) => set(e.target.value)}
          className={FIELD}
        />
      </div>
    );
  }

  /** 書き込む所。1 つの欄ごとに「前の語 [欄] 後の語」の行にして縦に並べる（D7） */
  function blanksField(key: string, pieces: string[], current: string[], set: (v: string[]) => void) {
    const rows = blankRows(pieces);
    const days = isDaysRows(rows);
    const noteId = idOf(`${key}.days`);
    return (
      <div key={key} className="space-y-2">
        {rows.map((row, i) => (
          <div key={i} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {/* 行が 2 つ以上のときは前の語の幅をそろえ、欄の左端を縦にそろえる（「残り日数」が 4 字） */}
            {row.before && <span className={rows.length > 1 ? "inline-block min-w-[4em]" : undefined}>{row.before}</span>}
            <input
              type="text"
              inputMode="numeric"
              id={idOf(`${key}.${i}`)}
              aria-label={blankAriaLabel(pieces, i)}
              aria-describedby={days ? noteId : undefined}
              value={current[i] ?? ""}
              onChange={(e) => set(rows.map((_, j) => (j === i ? e.target.value : (current[j] ?? ""))))}
              className="field min-w-0"
              style={{ width: "4em" }}
            />
            {row.after && <span>{row.after}</span>}
          </div>
        ))}
        {/* 試作と本番化の合計と残り日数の比べ（D8）。1 字打つたびに読み上げないよう aria-live にはせず、
            欄の説明（aria-describedby）として結ぶ（次の欄へ移ったときに読まれる） */}
        {days && (
          <p id={noteId} className="meta">
            {daysNote(rows, current) ?? ""}
          </p>
        )}
      </div>
    );
  }

  function tableField(part: Extract<Part, { kind: "table" }>, fixedIds: { id: string; line: string }[]) {
    const rows = Array.isArray(values[part.key]) ? (values[part.key] as string[][]) : [];
    const addId = idOf(`${part.key}.add`);
    const keys = keysFor(part.key, rows.length);
    return (
      <div key={part.key} className="space-y-3">
        {rows.map((row, r) => {
          const legend = row[0]?.trim() || `${r + 1}行目`;
          return (
            <fieldset key={keys[r]} className="panel min-w-0 space-y-2 px-3 py-3">
              <legend className="max-w-full px-1 font-bold [overflow-wrap:anywhere]">{legend}</legend>
              {part.header.map((name, c) => {
                const id = idOf(`${part.key}.${r}.${c}`);
                const described = fixedIds.filter((f) => f.line.includes(name)).map((f) => f.id);
                return (
                  <div key={c} className="space-y-1">
                    <label htmlFor={id} className="field-label block">
                      {name}
                    </label>
                    <input
                      type="text"
                      id={id}
                      value={row[c] ?? ""}
                      aria-describedby={described.length > 0 ? described.join(" ") : undefined}
                      onChange={(e) => onChange(setTableCell(values, part.key, r, c, e.target.value))}
                      className={FIELD}
                    />
                  </div>
                );
              })}
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                aria-label={`この行を消す（${legend}）`}
                onClick={() => {
                  const next = removeRowWithConfirm(values, part.key, r, confirmRemove);
                  if (!next) return;
                  forgetKey(part.key, r);
                  pendingFocus.current = addId;
                  onChange(next);
                }}
              >
                この行を消す
              </button>
            </fieldset>
          );
        })}
        <button
          type="button"
          id={addId}
          className="btn btn-sm btn-secondary"
          onClick={() => {
            pendingFocus.current = idOf(`${part.key}.${rows.length}.1`);
            onChange(addTableRow(values, part.key, part.header.length));
          }}
        >
          ＋ 行を足す
        </button>
      </div>
    );
  }

  /** 入れ物の部品を並べる（fallbackLabel は説明の無い文・ラベルの無い一覧のラベル） */
  function partsOf(container: Container, fallbackLabel: string) {
    const fixedIds = container.parts.flatMap((p, i) =>
      p.kind === "fixed" ? [{ id: idOf(`${container.key}.fixed${i}`), line: p.line }] : [],
    );
    return container.parts.map((part, i) => {
      switch (part.kind) {
        case "text":
        case "item":
        case "list": {
          const info = describe(part, part.kind === "text" ? "説明" : fallbackLabel);
          return textField(part, idOf(part.key), text(part.key), (v) => onChange(setValue(values, part.key, v)), info);
        }
        case "blanks": {
          const current = Array.isArray(values[part.key]) ? (values[part.key] as string[]) : [];
          return blanksField(part.key, part.pieces, current, (v) => onChange(setValue(values, part.key, v)));
        }
        case "fixed":
          return (
            <p key={`fixed${i}`} id={idOf(`${container.key}.fixed${i}`)} className="meta">
              {part.line}
            </p>
          );
        case "table":
          return tableField(part, fixedIds);
      }
    });
  }

  /** 小節（固定の ###）。欄が 1 つなら見出しをラベルに */
  function subsection(container: Container) {
    const single = singleField(container, false);
    if (single && "key" in single) {
      const info = describe(single, container.heading);
      const merged =
        single.kind === "text"
          ? { label: container.heading, help: single.hint, placeholder: single.hint }
          : { ...info, label: container.heading };
      return textField(single, idOf(single.key), text(single.key), (v) => onChange(setValue(values, single.key, v)), merged);
    }
    return (
      <fieldset key={container.key} className="min-w-0 space-y-3">
        <legend className="field-label max-w-full font-bold [overflow-wrap:anywhere]">{container.heading}</legend>
        {partsOf(container, headingKey(container.heading))}
      </fieldset>
    );
  }

  function repeatGroup(section: Section, repeat: RepeatGroup) {
    const entries = Array.isArray(values[repeat.key]) ? (values[repeat.key] as RepeatEntry[]) : [];
    const addId = idOf(`${repeat.key}.add`);
    const contentLabel = headingKey(section.heading);
    const keys = keysFor(repeat.key, entries.length);
    return (
      <div className="space-y-3">
        {entries.map((entry, n) => {
          const legend = entry.name.trim() || `${repeat.nameLabel} ${n + 1}`;
          const nameId = idOf(`${repeat.key}.${n}.name`);
          const setEntry = (next: RepeatEntry) => onChange(setRepeatEntry(values, repeat.key, n, next));
          return (
            <fieldset key={keys[n]} className="panel min-w-0 space-y-3 px-3 py-3">
              <legend className="max-w-full px-1 font-bold [overflow-wrap:anywhere]">{legend}</legend>
              <div className="space-y-1">
                <label htmlFor={nameId} className="field-label block">
                  {repeat.nameLabel}
                </label>
                <input
                  type="text"
                  id={nameId}
                  value={entry.name}
                  onChange={(e) => setEntry({ ...entry, name: e.target.value })}
                  className={FIELD}
                />
              </div>
              {repeat.parts.map((part) => {
                if (!("key" in part)) return null;
                const id = idOf(`${repeat.key}.${n}.${part.key}`);
                const info = describe(part, contentLabel);
                return textField(
                  part,
                  id,
                  entry.values[part.key] ?? "",
                  (v) => setEntry({ ...entry, values: { ...entry.values, [part.key]: v } }),
                  info,
                );
              })}
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                aria-label={`消す（${legend}）`}
                onClick={() => {
                  const next = removeEntryWithConfirm(values, repeat.key, n, confirmRemove);
                  if (!next) return;
                  forgetKey(repeat.key, n);
                  pendingFocus.current = addId;
                  onChange(next);
                }}
              >
                消す
              </button>
            </fieldset>
          );
        })}
        <button
          type="button"
          id={addId}
          className="btn btn-sm btn-secondary"
          aria-label={`${section.heading}に、もう1つ足す`}
          onClick={() => {
            pendingFocus.current = idOf(`${repeat.key}.${entries.length}.name`);
            onChange(addRepeatEntry(values, repeat.key, repeat.parts));
          }}
        >
          ＋ もう1つ足す
        </button>
      </div>
    );
  }

  function section(sec: Section) {
    const extra = sec.subsections.length > 0 || sec.repeat !== null || sec.headingPieces !== null;
    const single = singleField(sec, extra);
    if (single && "key" in single) {
      const info =
        single.kind === "text"
          ? { label: sec.heading, help: single.hint, placeholder: single.hint }
          : { ...describe(single, sec.heading), label: sec.heading };
      return (
        <section key={sec.key} className="min-w-0">
          {textField(single, idOf(single.key), text(single.key), (v) => onChange(setValue(values, single.key, v)), info, true)}
        </section>
      );
    }
    const legend = sec.headingPieces ? headingKey(sec.heading) : sec.heading;
    const headingBlanks = Array.isArray(values[`${sec.key}.h`]) ? (values[`${sec.key}.h`] as string[]) : [];
    return (
      <fieldset key={sec.key} className="min-w-0 space-y-3">
        <legend className="field-label max-w-full font-bold [overflow-wrap:anywhere]">{legend}</legend>
        {sec.headingPieces &&
          blanksField(`${sec.key}.h`, sec.headingPieces, headingBlanks, (v) => onChange(setValue(values, `${sec.key}.h`, v)))}
        {partsOf(sec, headingKey(sec.heading))}
        {sec.subsections.map((sub) => subsection(sub))}
        {sec.repeat && repeatGroup(sec, sec.repeat)}
      </fieldset>
    );
  }

  return (
    <div className="space-y-8">
      {shape.root.parts.length > 0 && <div className="space-y-3">{partsOf(shape.root, shape.title)}</div>}
      {shape.sections.map((sec) => section(sec))}
    </div>
  );
}
