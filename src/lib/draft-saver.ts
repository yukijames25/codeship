import { useEffect, useMemo } from "react";
import { createDebouncer } from "@/lib/use-debounced-callback";

export interface DraftSaver<D> {
  /** 内容が変わった。delayMs 後に保存する（その間の変更はまとめる）。 */
  change: (draft: D) => void;
  /** 未保存の内容があれば今すぐ保存する。無ければ何もしない。 */
  flush: () => void;
  /** まだ保存できていない内容があるか（保存に失敗した内容も含む）。 */
  isDirty: () => boolean;
  /** isDirty に加えて、送ったがまだ結果が返っていない保存があるか（画面を離れる前の確認に使う）。 */
  hasUnsaved: () => boolean;
  /** 未送信の変更を今すぐ送り、送った保存がすべて終わるまで待つ。全部保存できたら true。 */
  settle: () => Promise<boolean>;
  /** 予約している保存と再送を取り消し、以後は何も保存しない。 */
  dispose: () => void;
}

/**
 * 下書きの自動保存。save が false を返すか例外を出したら、その内容を未保存に戻す
 * （次の flush・変更で送り直す）。さらに retryMs 後に1回だけ自動で送り直す。
 * 自動の再送は、新しい変更があるまで繰り返さない。
 */
export function createDraftSaver<D>(
  save: (draft: D) => Promise<boolean>,
  { delayMs, retryMs }: { delayMs: number; retryMs: number },
): DraftSaver<D> {
  let latest: D | undefined;
  let dirty = false;
  /** flush ごとに増やす。最後に送った保存の結果だけを見る */
  let seq = 0;
  let retryUsed = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  /** 送ったがまだ結果が返っていない保存 */
  const inFlight = new Set<Promise<unknown>>();

  const debouncer = createDebouncer(() => flush(), delayMs);

  function clearRetry() {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  }

  function change(draft: D) {
    latest = draft;
    dirty = true;
    if (disposed) return;
    retryUsed = false;
    clearRetry();
    debouncer.call();
  }

  function flush() {
    debouncer.cancel();
    clearRetry();
    if (!dirty || disposed) return;
    dirty = false;
    const draft = latest as D;
    const mySeq = ++seq;

    let pending: Promise<boolean>;
    try {
      pending = Promise.resolve(save(draft));
    } catch {
      pending = Promise.resolve(false);
    }
    const done = pending
      .catch(() => false)
      .then((ok) => {
        // 成功した / あとから別の保存を送った / その後に変更があった（dirty で latest は新しい）なら何もしない
        if (ok || mySeq !== seq || dirty) return;
        // 失敗した内容（= latest）を未保存に戻す
        dirty = true;
        if (!retryUsed && !disposed) {
          retryUsed = true;
          retryTimer = setTimeout(flush, retryMs);
        }
      });
    inFlight.add(done);
    void done.finally(() => inFlight.delete(done));
  }

  async function settle(): Promise<boolean> {
    flush();
    // 待っている間に増えた保存も待つ
    while (inFlight.size > 0) {
      await Promise.all([...inFlight]);
    }
    return !dirty;
  }

  function dispose() {
    disposed = true;
    debouncer.cancel();
    clearRetry();
  }

  return { change, flush, isDirty: () => dirty, hasUnsaved: () => dirty || inFlight.size > 0, settle, dispose };
}

/**
 * React 用。save と設定が変わらない限り同じ saver を返す（save は useCallback で安定させる）。
 * アンマウント時に未保存の内容があれば送る。
 */
export function useDraftSaver<D>(
  save: (draft: D) => Promise<boolean>,
  delayMs: number,
  retryMs: number,
): DraftSaver<D> {
  const saver = useMemo(() => createDraftSaver(save, { delayMs, retryMs }), [save, delayMs, retryMs]);
  useEffect(() => () => saver.flush(), [saver]);
  return saver;
}
