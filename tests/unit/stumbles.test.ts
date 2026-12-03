import { describe, expect, test } from "vitest";
import { stumbleInputSchema } from "@/lib/stumbles";

const valid = {
  occurredOn: "2026-12-03",
  title: "flex が効かない",
  whatHappened: "横に並ばない",
  whatTried: "display を確認した",
  externalAi: "",
  resolution: "",
  resolved: false,
};

function firstMessage(input: unknown): string | undefined {
  const r = stumbleInputSchema.safeParse(input);
  return r.success ? undefined : r.error.issues[0]?.message;
}

describe("stumbleInputSchema", () => {
  test("正しい入力は通る", () => {
    expect(stumbleInputSchema.safeParse(valid).success).toBe(true);
  });
  test("題名が空（空白だけも）なら失敗", () => {
    expect(firstMessage({ ...valid, title: "" })).toBe("題名を入力してください");
    expect(firstMessage({ ...valid, title: "   " })).toBe("題名を入力してください");
  });
  test("題名は100文字まで", () => {
    expect(stumbleInputSchema.safeParse({ ...valid, title: "あ".repeat(100) }).success).toBe(true);
    expect(firstMessage({ ...valid, title: "あ".repeat(101) })).toBe("題名は100文字までです");
  });
  test("ほかの欄は2,000文字まで（2,001文字は失敗）", () => {
    const fields = [
      ["whatHappened", "何が起きたか"],
      ["whatTried", "試したこと"],
      ["externalAi", "外部のAIに聞いたこと"],
      ["resolution", "解決方法"],
    ] as const;
    for (const [key, label] of fields) {
      expect(stumbleInputSchema.safeParse({ ...valid, [key]: "a".repeat(2000) }).success).toBe(true);
      expect(firstMessage({ ...valid, [key]: "a".repeat(2001) })).toBe(`${label}は2,000文字までです`);
    }
  });
  test("日付は YYYY-MM-DD の実在する日付だけ", () => {
    expect(stumbleInputSchema.safeParse({ ...valid, occurredOn: "2028-02-29" }).success).toBe(true);
    for (const bad of ["2026-02-30", "2026-13-01", "2026/12/03", "2026-1-3", "", "20261203", "2026-12-03T00:00"]) {
      expect(firstMessage({ ...valid, occurredOn: bad })).toBe("日付の形式が正しくありません");
    }
  });
  test("resolved は真偽値", () => {
    expect(stumbleInputSchema.safeParse({ ...valid, resolved: "yes" }).success).toBe(false);
  });
});
