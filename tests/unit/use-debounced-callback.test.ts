import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createDebouncer } from "@/lib/use-debounced-callback";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createDebouncer", () => {
  test("連続で呼ぶと、最後の1回だけが ms 後に実行される", () => {
    const fn = vi.fn();
    const d = createDebouncer(fn, 1500);
    d.call("a");
    vi.advanceTimersByTime(1000);
    d.call("b");
    vi.advanceTimersByTime(1000);
    d.call("c");
    vi.advanceTimersByTime(1499);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith("c");
  });

  test("flush で待たずにすぐ実行し、そのあとタイマーでは実行しない", () => {
    const fn = vi.fn();
    const d = createDebouncer(fn, 1500);
    d.call(1, 2);
    d.flush();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(1, 2);
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("待っている呼び出しが無ければ flush は何もしない", () => {
    const fn = vi.fn();
    const d = createDebouncer(fn, 1500);
    d.flush();
    expect(fn).not.toHaveBeenCalled();
    d.call("x");
    vi.advanceTimersByTime(1500);
    d.flush();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("cancel すると実行しない", () => {
    const fn = vi.fn();
    const d = createDebouncer(fn, 1500);
    d.call("x");
    d.cancel();
    vi.advanceTimersByTime(5000);
    d.flush();
    expect(fn).not.toHaveBeenCalled();
  });
});
