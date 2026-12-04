import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  firstUnreadLesson,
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
  it("firstUnreadLesson returns the first unread id, moving on as lessons are read", () => {
    const ids = ["day0-a", "day0-b", "day1"];
    expect(firstUnreadLesson(null, "u1", ids)).toBe("day0-a");
    markLessonReadInSession(null, "u1", "day0-a");
    expect(firstUnreadLesson(null, "u1", ids)).toBe("day0-b");
    markLessonReadInSession(null, "u1", "day0-b");
    markLessonReadInSession(null, "u1", "day1");
    expect(firstUnreadLesson(null, "u1", ids)).toBeNull();
    expect(firstUnreadLesson(null, "u2", ids)).toBe("day0-a");
    expect(firstUnreadLesson(null, "u1", [])).toBeNull();
  });
});
