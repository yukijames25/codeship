import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  markLessonReadInSession,
  readLessonState,
  resetLessonReadSession,
  subscribeLessonRead,
} from "@/lib/use-lesson-read";

const throwing = {
  getItem() {
    throw new Error("x");
  },
  setItem() {
    throw new Error("x");
  },
} as unknown as Storage;

beforeEach(() => resetLessonReadSession());

describe("use-lesson-read logic", () => {
  it("notifies every subscriber and stops after unsubscribe", () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = subscribeLessonRead(a);
    subscribeLessonRead(b);
    markLessonReadInSession(null, "u1", "x");
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    offA();
    markLessonReadInSession(null, "u1", "y");
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
  });
  it("shows read in session even when storage throws", () => {
    expect(readLessonState(throwing, "u1", "x")).toBe(false);
    markLessonReadInSession(throwing, "u1", "x");
    expect(readLessonState(throwing, "u1", "x")).toBe(true);
    expect(readLessonState(throwing, "u2", "x")).toBe(false);
  });
});
