import { afterEach, describe, expect, it, vi } from "vitest";
import { OPERATE_BUDGET_MS, formatOperations, operateAfter, type OperationFacts } from "../../../scripts/sim/operate";
import type { RunResult } from "../../../src/lib/runner/srcdoc";

const HEAD = "■ 操作の結果（道具が、同じコードをもう一度動かして試しました。採点には入りません）";
const empty: OperationFacts = { labels: [], unlabeled: [], numbers: [], buttons: [] };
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
  it("名札のつながっていない入力欄（r8 skimmer html-03 #1）", () => {
    expect(
      fmt({ labels: [{ text: "品名", control: '入力欄（id="item"）' }], unlabeled: ['入力欄（id="price"）'] }),
    ).toBe(
      `${HEAD}\n名札『品名』を押すと: 入力欄（id="item"）にカーソルが入ります\n入力欄（id="price"）には、押すとカーソルが入る名札がありません`,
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

describe("operateAfter", () => {
  afterEach(() => vi.useRealTimers());
  const graded = { timedOut: false, logs: ["x"], errors: [] } as unknown as RunResult;
  const pageOf = (frame: unknown) =>
    ({ locator: () => ({ elementHandle: async () => ({ contentFrame: async () => frame }) }) }) as never;
  // 何も無いページ: probe は空の事実で終わる
  const emptyFrame = {
    evaluate: async () => [],
    evaluateHandle: async () => ({ getProperties: async () => new Map() }),
    waitForTimeout: async () => undefined,
  };

  it("基準: 再実行が済み、試しも通れば onOperations が呼ばれ、graded は同じ", async () => {
    const seen: OperationFacts[] = [];
    const out = await operateAfter(pageOf(emptyFrame), async () => ({ timedOut: false }) as RunResult, graded, (f) => seen.push(f));
    expect(out).toBe(graded);
    expect(seen).toEqual([{ labels: [], unlabeled: [], numbers: [], buttons: [] }]);
  });
  it("再実行が時間切れなら、onOperations を呼ばず graded は同じ", async () => {
    const onOps = vi.fn();
    const out = await operateAfter(pageOf(emptyFrame), async () => ({ timedOut: true }) as RunResult, graded, onOps);
    expect(onOps).not.toHaveBeenCalled();
    expect(out).toBe(graded);
  });
  it("probe が投げたら、onOperations を呼ばず graded は同じ", async () => {
    const onOps = vi.fn();
    const frame = {
      ...emptyFrame,
      evaluate: async () => {
        throw new Error("frame detached");
      },
    };
    const out = await operateAfter(pageOf(frame), async () => ({ timedOut: false }) as RunResult, graded, onOps);
    expect(onOps).not.toHaveBeenCalled();
    expect(out).toBe(graded);
  });
  it("probe が投げたら、そのエラーの文を onError に渡す（学習者に見える節には出さない）", async () => {
    const onOps = vi.fn();
    const errors: string[] = [];
    const frame = {
      ...emptyFrame,
      evaluate: async () => {
        throw new ReferenceError("__name is not defined");
      },
    };
    const out = await operateAfter(pageOf(frame), async () => ({ timedOut: false }) as RunResult, graded, onOps, (m) =>
      errors.push(m),
    );
    expect(onOps).not.toHaveBeenCalled();
    expect(out).toBe(graded);
    expect(errors).toEqual(["ReferenceError: __name is not defined"]);
  });
  it("再実行が時間切れなのはエラーではない: onError を呼ばない", async () => {
    const onError = vi.fn();
    await operateAfter(pageOf(emptyFrame), async () => ({ timedOut: true }) as RunResult, graded, vi.fn(), onError);
    expect(onError).not.toHaveBeenCalled();
  });
  it("上限（OPERATE_BUDGET_MS）を超えたら、onOperations を呼ばず graded は同じ", async () => {
    vi.useFakeTimers();
    const onOps = vi.fn();
    const hung = { ...emptyFrame, evaluate: () => new Promise(() => undefined) };
    const p = operateAfter(pageOf(hung), async () => ({ timedOut: false }) as RunResult, graded, onOps);
    await vi.advanceTimersByTimeAsync(OPERATE_BUDGET_MS + 1);
    expect(await p).toBe(graded);
    expect(onOps).not.toHaveBeenCalled();
  });
});
