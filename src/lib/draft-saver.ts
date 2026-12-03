import { useEffect, useMemo } from "react";
import { createDebouncer } from "@/lib/use-debounced-callback";

export interface DraftSaver<D> {
  /** 内容が変わった。delayMs 後に保存する（その間の変更はまとめる）。 */
  change: (draft: D) => void;
  /** 未保存の内容があれば今すぐ保存する。無ければ何もしない。 */
  flush: () => void;
  /** まだ保存できていない内容があるか（保存に失敗した内容も含む）。 */
  isDirty: () => boolean;
  /** 予約している保存と再送を取り消す。 */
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

  const debouncer = createDebouncer(() => flush(), delayMs);

  function clearRetry() {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  }

  function change(draft: D) {
    latest = draft;
    dirty = true;
    retryUsed = false;
    clearRetry();
    debouncer.call();
  }

  function flush() {
    debouncer.cancel();
    clearRetry();
    if (!dirty) return;
    dirty = false;
    const draft = latest as D;
    const mySeq = ++seq;

    let pending: Promise<boolean>;
    try {
      pending = Promise.resolve(save(draft));
    } catch {
      pending = Promise.resolve(false);
    }
    void pending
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
  }

  function dispose() {
    disposed = true;
    debouncer.cancel();
    clearRetry();
  }

  return { change, flush, isDirty: () => dirty, dispose };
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
