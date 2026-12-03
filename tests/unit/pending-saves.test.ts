import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { hasUnsavedEdits, registerPendingSaves, settlePendingSaves } from "@/lib/pending-saves";

const cleanups: (() => void)[] = [];

function source(opts: { unsaved: boolean; settle: () => Promise<boolean> }) {
  const src = { hasUnsaved: vi.fn(() => opts.unsaved), settle: vi.fn(opts.settle) };
  cleanups.push(registerPendingSaves(src));
  return src;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const c of cleanups.splice(0)) c();
  vi.useRealTimers();
});

describe("pending-saves", () => {
  test("登録が無ければ未保存なし・すぐ true", async () => {
    expect(hasUnsavedEdits()).toBe(false);
    await expect(settlePendingSaves(1000)).resolves.toBe(true);
  });

  test("どれかに未保存があれば hasUnsavedEdits は true", () => {
    source({ unsaved: false, settle: async () => true });
    expect(hasUnsavedEdits()).toBe(false);
    source({ unsaved: true, settle: async () => true });
    expect(hasUnsavedEdits()).toBe(true);
  });

  test("settlePendingSaves はすべての保存を待ち、全部保存できたら true", async () => {
    const a = source({ unsaved: true, settle: async () => true });
    const b = source({ unsaved: true, settle: async () => true });
    await expect(settlePendingSaves(1000)).resolves.toBe(true);
    expect(a.settle).toHaveBeenCalledTimes(1);
    expect(b.settle).toHaveBeenCalledTimes(1);
  });

  test("1つでも保存できなければ false", async () => {
    source({ unsaved: true, settle: async () => true });
    source({ unsaved: true, settle: async () => false });
    await expect(settlePendingSaves(1000)).resolves.toBe(false);
  });

  test("時間内に終わらなければ false（ログアウトなどを止めたままにしない）", async () => {
    source({ unsaved: true, settle: () => new Promise<boolean>(() => {}) });
    const p = settlePendingSaves(1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(p).resolves.toBe(false);
  });

  test("登録を外したものは見ない", async () => {
    const unregister = registerPendingSaves({ hasUnsaved: () => true, settle: async () => false });
    unregister();
    expect(hasUnsavedEdits()).toBe(false);
    await expect(settlePendingSaves(1000)).resolves.toBe(true);
  });
});
