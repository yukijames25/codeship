import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createDraftSaver } from "@/lib/draft-saver";

const DELAY = 1500;
const RETRY = 5000;

function deferred() {
  let resolve!: (ok: boolean) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<boolean>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createDraftSaver", () => {
  test("連続した変更は最後の1回だけを delay 後に保存する", async () => {
    const save = vi.fn(async () => true);
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.change("a");
    s.change("b");
    await vi.advanceTimersByTimeAsync(DELAY);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("b");
    expect(s.isDirty()).toBe(false);
  });

  test("flush はすぐ保存し、変更が無ければ何もしない", async () => {
    const save = vi.fn(async () => true);
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.flush();
    expect(save).not.toHaveBeenCalled();
    s.change("a");
    s.flush();
    expect(save).toHaveBeenCalledWith("a");
    await vi.advanceTimersByTimeAsync(DELAY * 10);
    expect(save).toHaveBeenCalledTimes(1);
  });

  test("失敗したら未保存に戻し、次の flush で同じ内容を送り直す", async () => {
    const save = vi.fn(async () => false);
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.change("a");
    s.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.isDirty()).toBe(true);
    save.mockResolvedValue(true);
    s.flush();
    expect(save).toHaveBeenLastCalledWith("a");
    expect(save).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.isDirty()).toBe(false);
  });

  test("例外も失敗として扱う", async () => {
    const save = vi.fn(async () => {
      throw new Error("network");
    });
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.change("a");
    s.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.isDirty()).toBe(true);
  });

  test("失敗したら retryMs 後に1回だけ自動で送り直す（それも失敗したらもう繰り返さない）", async () => {
    const save = vi.fn(async () => false);
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.change("a");
    await vi.advanceTimersByTimeAsync(DELAY);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RETRY - 1);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith("a");
    await vi.advanceTimersByTimeAsync(RETRY * 10);
    expect(save).toHaveBeenCalledTimes(2);
    expect(s.isDirty()).toBe(true);
  });

  test("新しい変更のあとの失敗には、また1回だけ自動の再送がある", async () => {
    const save = vi.fn(async () => false);
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.change("a");
    await vi.advanceTimersByTimeAsync(DELAY + RETRY);
    expect(save).toHaveBeenCalledTimes(2);
    s.change("b");
    await vi.advanceTimersByTimeAsync(DELAY + RETRY);
    expect(save).toHaveBeenCalledTimes(4);
    expect(save).toHaveBeenLastCalledWith("b");
  });

  test("保存中に新しい変更があれば、古い保存の失敗で新しい内容を上書きしない", async () => {
    const first = deferred();
    const save = vi.fn((d: string) => (d === "a" ? first.promise : Promise.resolve(true)));
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.change("a");
    s.flush();
    s.change("b");
    first.resolve(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.isDirty()).toBe(true);
    s.flush();
    expect(save).toHaveBeenLastCalledWith("b");
    await vi.advanceTimersByTimeAsync(RETRY * 2);
    expect(save).toHaveBeenCalledTimes(2);
  });

  test("あとから送った保存が成功していれば、先に送った保存の失敗は無視する", async () => {
    const first = deferred();
    const save = vi.fn((d: string) => (d === "a" ? first.promise : Promise.resolve(true)));
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.change("a");
    s.flush();
    s.change("b");
    s.flush();
    await vi.advanceTimersByTimeAsync(0);
    first.resolve(false);
    await vi.advanceTimersByTimeAsync(RETRY * 2);
    expect(s.isDirty()).toBe(false);
    expect(save).toHaveBeenCalledTimes(2);
  });

  test("dispose で予約（保存・再送）を取り消す", async () => {
    const save = vi.fn(async () => false);
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.change("a");
    s.dispose();
    await vi.advanceTimersByTimeAsync(DELAY + RETRY);
    expect(save).not.toHaveBeenCalled();
  });

  test("dispose のあとは、変更や flush があっても二度と保存しない", async () => {
    const save = vi.fn(async () => true);
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.dispose();
    s.change("a");
    s.flush();
    await vi.advanceTimersByTimeAsync(DELAY + RETRY);
    expect(save).not.toHaveBeenCalled();
  });

  test("hasUnsaved: 未送信の変更か、送って結果を待っている保存があれば true", async () => {
    const first = deferred();
    const save = vi.fn(() => first.promise);
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    expect(s.hasUnsaved()).toBe(false);
    s.change("a");
    expect(s.hasUnsaved()).toBe(true);
    s.flush();
    // 送った直後は dirty ではないが、まだ届いたか分からない
    expect(s.isDirty()).toBe(false);
    expect(s.hasUnsaved()).toBe(true);
    first.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.hasUnsaved()).toBe(false);
  });

  test("hasUnsaved: 保存に失敗した内容が残っていれば true", async () => {
    const save = vi.fn(async () => false);
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.change("a");
    s.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.hasUnsaved()).toBe(true);
  });

  test("settle: 未送信の変更を送り、送った保存がすべて終わるまで待つ。全部保存できたら true", async () => {
    const first = deferred();
    const save = vi.fn(() => first.promise);
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.change("a");
    let settled: boolean | undefined;
    void s.settle().then((v) => (settled = v));
    expect(save).toHaveBeenCalledWith("a");
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBeUndefined();
    first.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(true);
  });

  test("settle: 保存に失敗したら false（自動の再送は待たない）", async () => {
    const save = vi.fn(async () => false);
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    s.change("a");
    await expect(s.settle()).resolves.toBe(false);
  });

  test("settle: 何も無ければすぐ true", async () => {
    const save = vi.fn(async () => true);
    const s = createDraftSaver<string>(save, { delayMs: DELAY, retryMs: RETRY });
    await expect(s.settle()).resolves.toBe(true);
    expect(save).not.toHaveBeenCalled();
  });
});
