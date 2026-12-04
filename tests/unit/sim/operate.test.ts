import { describe, expect, it } from "vitest";
import { formatOperations, type OperationFacts } from "../../../scripts/sim/operate";

const HEAD = "■ 操作の結果（道具が、同じコードをもう一度動かして試しました。採点には入りません）";
const empty: OperationFacts = { labels: [], numbers: [], buttons: [] };
const btn = (o: Partial<OperationFacts["buttons"][number]>) => ({
  text: "追加",
  pressed: true,
  logs: [],
  errors: [],
  pageChanged: false,
  ...o,
});
const fmt = (f: Partial<OperationFacts>) => formatOperations({ ...empty, ...f });

describe("formatOperations", () => {
  it("3つとも空なら空の文字列", () => {
    expect(fmt({})).toBe("");
  });
  it("名札: 入力欄にカーソルが入る", () => {
    expect(fmt({ labels: [{ text: "金額", control: '入力欄（id="p"）' }] })).toBe(
      `${HEAD}\n名札『金額』を押すと: 入力欄（id="p"）にカーソルが入ります`,
    );
  });
  it("名札: どこにも入らない", () => {
    expect(fmt({ labels: [{ text: "品名", control: null }] })).toBe(
      `${HEAD}\n名札『品名』を押すと: どの入力欄にもカーソルは入りません`,
    );
  });
  it("数の入力欄: 何も入らない", () => {
    expect(fmt({ numbers: [{ name: '入力欄（id="p"）', value: "" }] })).toBe(
      `${HEAD}\n入力欄（id="p"）に「あ」を打つと: 何も入りません（空のままです）`,
    );
  });
  it("数の入力欄: 値が入る", () => {
    expect(fmt({ numbers: [{ name: '入力欄（type="number"）', value: "5" }] })).toBe(
      `${HEAD}\n入力欄（type="number"）に「あ」を打つと: 「5」が入りました`,
    );
  });
  it("ボタン: 出力が出る", () => {
    expect(fmt({ buttons: [btn({ logs: ["押した", "2"] })] })).toBe(
      `${HEAD}\nボタン『追加』を押すと: 出力に「押した」「2」が出ました`,
    );
  });
  it("ボタン: エラー（ループ上限は決まった文）", () => {
    expect(fmt({ buttons: [btn({ errors: ["TypeError: x"], logs: ["a"] })] })).toBe(
      `${HEAD}\nボタン『追加』を押すと: エラーが出ました: TypeError: x`,
    );
    expect(fmt({ buttons: [btn({ errors: ["CODESHIP_LOOP_LIMIT"] })] })).toContain(
      "エラーが出ました: ループが長すぎたので止めました",
    );
  });
  it("ボタン: ページの文字が変わる", () => {
    expect(fmt({ buttons: [btn({ pageChanged: true })] })).toBe(
      `${HEAD}\nボタン『追加』を押すと: ページの文字が変わりました（出力はありません）`,
    );
  });
  it("ボタン: 何も変わらない", () => {
    expect(fmt({ buttons: [btn({})] })).toBe(
      `${HEAD}\nボタン『追加』を押すと: 出力もページの文字も変わりませんでした`,
    );
  });
  it("ボタン: 押せない", () => {
    expect(fmt({ buttons: [btn({ pressed: false })] })).toBe(`${HEAD}\nボタン『追加』を押せませんでした`);
  });
  it("行の順は 名札 → 数の入力欄 → ボタン", () => {
    const lines = fmt({
      buttons: [btn({})],
      numbers: [{ name: "入力欄", value: "" }],
      labels: [{ text: "a", control: null }],
    }).split("\n");
    expect(lines[1]).toContain("名札");
    expect(lines[2]).toContain("あ");
    expect(lines[3]).toContain("ボタン");
  });
});
