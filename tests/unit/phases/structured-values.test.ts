import { describe, expect, it } from "vitest";
import type { FormValues, Part } from "@/lib/phases/structured";
import {
  addRepeatEntry,
  addTableRow,
  isEntryEmpty,
  nextDayLabel,
  removeRepeatEntry,
  removeTableRow,
  setRepeatEntry,
  setTableCell,
  setValue,
} from "@/lib/phases/structured-values";

const parts: Part[] = [
  { kind: "item", key: "p0", label: "項目" },
  { kind: "item", key: "p1", label: "例" },
];

describe("値を変える関数", () => {
  it("setValue は元の値を変えない", () => {
    const before: FormValues = { a: "1", b: ["x"] };
    const after = setValue(before, "a", "2");
    expect(after).toEqual({ a: "2", b: ["x"] });
    expect(before).toEqual({ a: "1", b: ["x"] });
    expect(after).not.toBe(before);
  });

  it("addRepeatEntry は parts の鍵ごとに空文字のまとまりを足す", () => {
    const v = addRepeatEntry({ r: [{ name: "希望", values: { p0: "a", p1: "b" } }] }, "r", parts);
    expect(v.r).toEqual([
      { name: "希望", values: { p0: "a", p1: "b" } },
      { name: "", values: { p0: "", p1: "" } },
    ]);
  });

  it("setRepeatEntry は指定の 1 つだけ置きかえる", () => {
    const before: FormValues = { r: [{ name: "", values: { p0: "" } }, { name: "b", values: { p0: "" } }] };
    const v = setRepeatEntry(before, "r", 0, { name: "a", values: { p0: "x" } });
    expect(v.r).toEqual([{ name: "a", values: { p0: "x" } }, { name: "b", values: { p0: "" } }]);
    expect((before.r as unknown[])[0]).toEqual({ name: "", values: { p0: "" } });
  });

  it("removeRepeatEntry は指定の 1 つだけ消す", () => {
    const v = removeRepeatEntry(
      { r: [{ name: "a", values: {} }, { name: "b", values: {} }, { name: "c", values: {} }] },
      "r",
      1,
    );
    expect(v.r).toEqual([{ name: "a", values: {} }, { name: "c", values: {} }]);
  });

  it("isEntryEmpty は空白だけなら true", () => {
    expect(isEntryEmpty({ name: " ", values: { p0: "\n  " } })).toBe(true);
    expect(isEntryEmpty({ name: "", values: { p0: "x" } })).toBe(false);
    expect(isEntryEmpty({ name: "x", values: { p0: "" } })).toBe(false);
  });

  it("nextDayLabel: 4日目 → 5日目、空の表 → 1日目、「準備」→ \"\"", () => {
    expect(nextDayLabel([["4日目", "", ""]])).toBe("5日目");
    expect(nextDayLabel([])).toBe("1日目");
    expect(nextDayLabel([["準備", "", ""]])).toBe("");
  });

  it("addTableRow は日を数えて足す", () => {
    const v = addTableRow({ t: [["1日目", "試作:", ""]] }, "t", 3);
    expect(v.t).toEqual([
      ["1日目", "試作:", ""],
      ["2日目", "", ""],
    ]);
  });

  it("removeTableRow", () => {
    const v = removeTableRow({ t: [["a"], ["b"], ["c"]] }, "t", 0);
    expect(v.t).toEqual([["b"], ["c"]]);
  });

  it("setTableCell", () => {
    const before: FormValues = { t: [["1日目", "", ""]] };
    const v = setTableCell(before, "t", 0, 1, "試作: 画面");
    expect(v.t).toEqual([["1日目", "試作: 画面", ""]]);
    expect(before.t).toEqual([["1日目", "", ""]]);
  });
});
