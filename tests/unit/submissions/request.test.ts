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
});
