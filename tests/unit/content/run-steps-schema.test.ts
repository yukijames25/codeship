import { describe, expect, test } from "vitest";
import { assignmentFileSchema } from "@/lib/content/schema";
import { stepProblemError, type RunStep } from "@/lib/runner/steps";

function fileWith(extra: Record<string, unknown> = {}) {
  return {
    id: "x",
    write_in: "html",
    lesson: "day1-html",
    title: "t",
    day: 1,
    order: 1,
    points: 10,
    statement: "s",
    reflection_prompt: "r",
    starter: { html: "", css: "", js: "" },
    criteria: [{ id: "c1", condition: "c", deduct: 1, explain: "e", check: { type: "text_includes", text: "a" } }],
    ...extra,
  };
}

const parse = (run_steps: unknown) => assignmentFileSchema.safeParse(fileWith({ run_steps }));
const click = { click: "#a" };

describe("run_steps のスキーマ", () => {
  test("spec の mini-03 の台本（12手・reload 2回）が通り、RunStep に変わる", () => {
    const r = parse([
      { fill: { selector: "#item", value: "ジュース" } },
      { fill: { selector: "#price", value: "150" } },
      { click: "#add" },
      { fill: { selector: "#item", value: "パン" } },
      { fill: { selector: "#price", value: "200" } },
      { click: "#add" },
      { reload: true },
      { click: "#clear" },
      { fill: { selector: "#item", value: "おにぎり" } },
      { fill: { selector: "#price", value: "80" } },
      { click: "#add" },
      { reload: true },
    ]);
    expect(r.success).toBe(true);
    const expected: RunStep[] = [
      { kind: "fill", selector: "#item", value: "ジュース" },
      { kind: "fill", selector: "#price", value: "150" },
      { kind: "click", selector: "#add" },
      { kind: "fill", selector: "#item", value: "パン" },
      { kind: "fill", selector: "#price", value: "200" },
      { kind: "click", selector: "#add" },
      { kind: "reload" },
      { kind: "click", selector: "#clear" },
      { kind: "fill", selector: "#item", value: "おにぎり" },
      { kind: "fill", selector: "#price", value: "80" },
      { kind: "click", selector: "#add" },
      { kind: "reload" },
    ];
    expect(r.data?.runSteps).toEqual(expected);
    expect("run_steps" in (r.data ?? {})).toBe(false);
  });

  test("run_steps が無ければ runSteps の項目が無い", () => {
    const r = assignmentFileSchema.safeParse(fileWith());
    expect(r.success).toBe(true);
    expect("runSteps" in (r.data as object)).toBe(false);
  });

  test("value は空でもよい", () => {
    const r = parse([{ fill: { selector: "#a", value: "" } }]);
    expect(r.success).toBe(true);
    expect(r.data?.runSteps).toEqual([{ kind: "fill", selector: "#a", value: "" }]);
  });

  test("20手までは通り、reload は3回まで通る", () => {
    expect(parse(Array.from({ length: 20 }, () => click)).success).toBe(true);
    expect(parse([{ reload: true }, { reload: true }, { reload: true }]).success).toBe(true);
  });

  test("wait は待つミリ秒の手になり、1手2000まで・合計5000まで通る", () => {
    const r = parse([{ click: "#a" }, { wait: 800 }]);
    expect(r.success).toBe(true);
    expect(r.data?.runSteps).toEqual([
      { kind: "click", selector: "#a" },
      { kind: "wait", ms: 800 },
    ]);
    expect(parse([{ wait: 2000 }, { wait: 2000 }, { wait: 1000 }]).success).toBe(true);
  });

  test.each<[string, unknown]>([
    ["wait 0", [{ wait: 0 }]],
    ["wait 2001", [{ wait: 2001 }]],
    ["wait が小数", [{ wait: 1.5 }]],
    ["wait が文字", [{ wait: "800" }]],
    ["wait の合計が5000を超える", [{ wait: 2000 }, { wait: 2000 }, { wait: 1001 }]],
    ["21手", Array.from({ length: 21 }, () => click)],
    ["reload 4回", [{ reload: true }, { reload: true }, { reload: true }, { reload: true }]],
    ["空の配列", []],
    ["value 201字", [{ fill: { selector: "#a", value: "あ".repeat(201) } }]],
    ["不正なセレクタ（fill）", [{ fill: { selector: "#a[", value: "x" } }]],
    ["不正なセレクタ（click）", [{ click: "#a[" }]],
    ["click が空", [{ click: "" }]],
    ["reload: false", [{ reload: false }]],
    ["value が無い", [{ fill: { selector: "#a" } }]],
    ["1つの手に2つ", [{ click: "#a", reload: true }]],
    ["知らない手", [{ type: "#a" }]],
  ])("落ちる: %s", (_name, steps) => {
    const r = parse(steps);
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain("run_steps");
  });

  test("不正なセレクタのメッセージ", () => {
    const r = parse([{ click: "#a[" }]);
    expect(JSON.stringify(r.error?.issues)).toContain('run_steps のセレクタが不正です: \\"#a[\\"');
  });
});

describe("stepProblemError", () => {
  test("決まった文", () => {
    expect(stepProblemError("not-found", "#add")).toBe("自動の操作: `#add` が見つかりませんでした");
    expect(stepProblemError("not-input", "#add")).toBe("自動の操作: `#add` は入力欄ではありませんでした");
  });
});
