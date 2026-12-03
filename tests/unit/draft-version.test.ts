import { describe, expect, test, vi } from "vitest";
import { createVersionedSave, type SaveDraftResult } from "@/lib/draft-version";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const CONFLICT: SaveDraftResult = { ok: false, conflict: true, message: "別の画面", showToUser: true };

describe("createVersionedSave", () => {
  test("読み込んだときの updated_at を基準に送り、成功したら返った savedAt を次の基準にする", async () => {
    const send = vi.fn(async (_d: string, base: string | null) =>
      ({ ok: true, savedAt: base === "t0" ? "t1" : "t2" }) as SaveDraftResult,
    );
    const v = createVersionedSave(send, "t0");
    await v.save("a");
    await v.save("b");
    expect(send.mock.calls).toEqual([
      ["a", "t0"],
      ["b", "t1"],
    ]);
    expect(v.base()).toBe("t2");
  });

  test("下書きが無かったとき（基準 null）は null を送る", async () => {
    const send = vi.fn(async () => ({ ok: true, savedAt: "t1" }) as SaveDraftResult);
    const v = createVersionedSave(send, null);
    await v.save("a");
    expect(send).toHaveBeenCalledWith("a", null);
  });

  test("保存は1つずつ順に送る（前の保存の結果の savedAt を、次の保存の基準にする）", async () => {
    const first = deferred<SaveDraftResult>();
    const send = vi.fn((d: string) => (d === "a" ? first.promise : Promise.resolve({ ok: true, savedAt: "t2" } as const)));
    const v = createVersionedSave(send, "t0");
    const pa = v.save("a");
    const pb = v.save("b");
    await Promise.resolve();
    // a の結果が出るまで b は送らない（古い基準で送ると、自分の保存と衝突してしまう）
    expect(send).toHaveBeenCalledTimes(1);
    first.resolve({ ok: true, savedAt: "t1" });
    await pa;
    await pb;
    expect(send).toHaveBeenLastCalledWith("b", "t1");
  });

  test("失敗（衝突以外）では基準を変えず、次も同じ基準で送る", async () => {
    const send = vi
      .fn<(d: string, base: string | null) => Promise<SaveDraftResult>>()
      .mockResolvedValueOnce({ ok: false, message: "x", showToUser: false })
      .mockResolvedValueOnce({ ok: true, savedAt: "t1" });
    const v = createVersionedSave(send, "t0");
    expect((await v.save("a"))?.ok).toBe(false);
    await v.save("a");
    expect(send).toHaveBeenLastCalledWith("a", "t0");
    expect(v.inConflict()).toBe(false);
  });

  test("例外は ok:false にする（基準は変えない）", async () => {
    const send = vi.fn(async () => {
      throw new Error("network");
    });
    const v = createVersionedSave(send, "t0");
    expect(await v.save("a")).toEqual({ ok: false, message: "", showToUser: false });
    expect(v.base()).toBe("t0");
  });

  test("衝突したら onConflict を呼び、以後は何も送らない（新しい保存を上書きしない）", async () => {
    const onConflict = vi.fn();
    const send = vi.fn(async () => CONFLICT);
    const v = createVersionedSave(send, "t0", onConflict);
    expect(await v.save("a")).toEqual(CONFLICT);
    expect(onConflict).toHaveBeenCalledTimes(1);
    expect(v.inConflict()).toBe(true);
    expect(await v.save("b")).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });

  test("衝突の前に並んでいた保存も送らない", async () => {
    const first = deferred<SaveDraftResult>();
    const send = vi.fn(() => first.promise);
    const v = createVersionedSave(send, "t0");
    const pa = v.save("a");
    const pb = v.save("b");
    first.resolve(CONFLICT);
    await pa;
    expect(await pb).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
