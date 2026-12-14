import { describe, expect, it } from "vitest";
import { isAlignRow, splitTableRow } from "@/lib/markdown-table";

describe("splitTableRow", () => {
  it("両端の | の外を落とし、セルの前後の空白を取る", () => {
    expect(splitTableRow("| 1日目 | 試作: |  |")).toEqual(["1日目", "試作:", ""]);
  });
  it("\\| はセルの中の | に戻す", () => {
    expect(splitTableRow("| a \\| b | c |")).toEqual(["a | b", "c"]);
  });
  it("全角の ｜ も区切りにする", () => {
    expect(splitTableRow("｜1日目｜やる｜分かる｜")).toEqual(["1日目", "やる", "分かる"]);
  });
  it("| が無い行は null", () => {
    expect(splitTableRow("残り日数: 3 日")).toBeNull();
  });
});

describe("isAlignRow", () => {
  it("区切り行を見分ける", () => {
    expect(isAlignRow(splitTableRow("|---|:---:|---:|")!)).toBe(true);
    expect(isAlignRow(["1日目", "x", ""])).toBe(false);
  });
});
