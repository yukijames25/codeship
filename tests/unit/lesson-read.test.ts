import { describe, expect, it } from "vitest";
import { isLessonRead, lessonReadKey, markLessonRead } from "@/lib/lesson-read";

function memStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  } as unknown as Storage;
}
const throwing = {
  getItem() {
    throw new Error("blocked");
  },
  setItem() {
    throw new Error("blocked");
  },
} as unknown as Storage;

describe("lesson-read", () => {
  it("builds the key", () => {
    expect(lessonReadKey("u1", "day0-intro")).toBe("codeship:lesson-read:u1:day0-intro");
  });
  it("never throws when storage throws", () => {
    expect(isLessonRead(throwing, "u1", "x")).toBe(false);
    expect(markLessonRead(throwing, "u1", "x")).toBe(false);
  });
  it("handles null storage", () => {
    expect(isLessonRead(null, "u1", "x")).toBe(false);
    expect(markLessonRead(null, "u1", "x")).toBe(false);
  });
  it("is per user", () => {
    const s = memStorage();
    expect(markLessonRead(s, "u1", "x")).toBe(true);
    expect(isLessonRead(s, "u1", "x")).toBe(true);
    expect(isLessonRead(s, "u2", "x")).toBe(false);
  });
});
