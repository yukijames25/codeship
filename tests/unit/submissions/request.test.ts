import { describe, expect, test } from "vitest";
import { submissionRequestSchema } from "@/lib/submissions/request";

const valid = {
  assignmentId: "js-01-loop",
  html: "",
  css: "",
  js: "",
  reflection: "",
  run: { logs: [], errors: [], bodyText: "", timedOut: false },
};

describe("submissionRequestSchema", () => {
  test("正しい本文はそのまま通る", () => {
    expect(submissionRequestSchema.parse(valid)).toEqual(valid);
  });

  test("知らない項目（userId など）は取り除く", () => {
    const parsed = submissionRequestSchema.parse({
      ...valid,
      userId: "attacker",
      user_id: "attacker",
      run: { ...valid.run, extra: 1 },
    });
    expect(parsed).toEqual(valid);
    expect("userId" in parsed).toBe(false);
    expect("extra" in parsed.run).toBe(false);
  });

  test("HTML・CSS・JS は 50,000 文字まで、考察は 5,000 文字まで", () => {
    for (const key of ["html", "css", "js"] as const) {
      expect(submissionRequestSchema.safeParse({ ...valid, [key]: "a".repeat(50_000) }).success).toBe(true);
      expect(submissionRequestSchema.safeParse({ ...valid, [key]: "a".repeat(50_001) }).success).toBe(false);
    }
    expect(submissionRequestSchema.safeParse({ ...valid, reflection: "a".repeat(5_000) }).success).toBe(true);
    expect(submissionRequestSchema.safeParse({ ...valid, reflection: "a".repeat(5_001) }).success).toBe(false);
  });

  test("課題 ID が空なら通さない", () => {
    expect(submissionRequestSchema.safeParse({ ...valid, assignmentId: "" }).success).toBe(false);
  });

  test("logs / errors は 200 件・各 1000 文字、bodyText は 20,000 文字に切り詰める（エラーにしない）", () => {
    const parsed = submissionRequestSchema.parse({
      ...valid,
      run: {
        logs: Array.from({ length: 300 }, (_, i) => `${i}`.padEnd(1001, "x")),
        errors: Array.from({ length: 201 }, () => "e"),
        bodyText: "b".repeat(20_001),
        timedOut: false,
      },
    });
    expect(parsed.run.logs).toHaveLength(200);
    expect(parsed.run.logs[0]).toHaveLength(1000);
    expect(parsed.run.logs[199].startsWith("199")).toBe(true);
    expect(parsed.run.errors).toHaveLength(200);
    expect(parsed.run.bodyText).toHaveLength(20_000);
  });

  test("切り捨てる範囲より後ろの要素の型は問わない（先に件数を切る）", () => {
    const logs = [...Array.from({ length: 200 }, () => "ok"), 123];
    expect(submissionRequestSchema.safeParse({ ...valid, run: { ...valid.run, logs } }).success).toBe(true);
  });

  describe("run.dom", () => {
    const dom = {
      selectorCounts: [{ selector: "h1", count: 1 }],
      cssDecls: [
        { selector: "h1", property: "color", value: "red" },
        { selector: null, property: "color", value: "red" },
      ],
    };
    const withDom = (d: unknown) => ({ ...valid, run: { ...valid.run, dom: d } });

    test("dom が無くても、正しい dom があっても通る", () => {
      expect(submissionRequestSchema.parse(valid).run.dom).toBeUndefined();
      expect(submissionRequestSchema.parse(withDom(dom)).run.dom).toEqual(dom);
    });

    test("selectorCounts は 32 件、cssDecls は 64 件に切り詰める", () => {
      const parsed = submissionRequestSchema.parse(
        withDom({
          selectorCounts: Array.from({ length: 10_000 }, (_, i) => ({ selector: `s${i}`, count: i })),
          cssDecls: Array.from({ length: 10_000 }, () => ({ selector: null, property: "color", value: "red" })),
        }),
      );
      expect(parsed.run.dom?.selectorCounts).toHaveLength(32);
      expect(parsed.run.dom?.selectorCounts[31]).toEqual({ selector: "s31", count: 31 });
      expect(parsed.run.dom?.cssDecls).toHaveLength(64);
    });

    test("1 MB の value は 200 文字に切る", () => {
      const parsed = submissionRequestSchema.parse(
        withDom({ selectorCounts: [], cssDecls: [{ selector: "h1", property: "color", value: "x".repeat(1_000_000) }] }),
      );
      expect(parsed.run.dom?.cssDecls[0].value).toHaveLength(200);
    });

    test("型のちがい・負の count・長すぎるセレクタやプロパティは通さない", () => {
      const bad = [
        { ...dom, cssDecls: "x" },
        { ...dom, cssDecls: { 0: dom.cssDecls[0] } },
        { ...dom, selectorCounts: [{ selector: "h1", count: -1 }] },
        { ...dom, selectorCounts: [{ selector: "h1", count: 1.5 }] },
        { ...dom, selectorCounts: [{ selector: "a".repeat(201), count: 1 }] },
        { ...dom, cssDecls: [{ selector: "a".repeat(201), property: "color", value: "" }] },
        { ...dom, cssDecls: [{ selector: "h1", property: "a".repeat(65), value: "" }] },
        { ...dom, cssDecls: [{ selector: "h1", property: "color", value: 1 }] },
        "dom",
      ];
      for (const d of bad) expect(submissionRequestSchema.safeParse(withDom(d)).success, JSON.stringify(d).slice(0, 80)).toBe(false);
      expect(submissionRequestSchema.safeParse(withDom({ ...dom, selectorCounts: [{ selector: "a".repeat(200), count: 0 }] })).success).toBe(true);
    });

    test("dom の中の知らない項目は取り除く", () => {
      const parsed = submissionRequestSchema.parse(
        withDom({
          ...dom,
          extra: 1,
          selectorCounts: [{ selector: "h1", count: 1, extra: 1 }],
          cssDecls: [{ ...dom.cssDecls[0], extra: 1 }],
        }),
      );
      expect(parsed.run.dom).toEqual({ selectorCounts: [{ selector: "h1", count: 1 }], cssDecls: [dom.cssDecls[0]] });
    });
  });
});
