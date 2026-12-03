import { useEffect, useMemo } from "react";

export interface Debouncer<T extends unknown[]> {
  /** 呼び出しを予約する。ms 以内に再び呼ばれたら、前の予約は捨てて最後の引数だけを残す。 */
  call: (...args: T) => void;
  /** 予約があれば、待たずに今すぐ実行する。無ければ何もしない。 */
  flush: () => void;
  /** 予約を取り消す。 */
  cancel: () => void;
}

/** 最後の呼び出しから ms 経ったら fn を1回だけ実行する。 */
export function createDebouncer<T extends unknown[]>(fn: (...args: T) => void, ms: number): Debouncer<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingArgs: T | null = null;

  function cancel() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    pendingArgs = null;
  }

  function flush() {
    if (pendingArgs === null) return;
    const args = pendingArgs;
    cancel();
    fn(...args);
  }

  function call(...args: T) {
    if (timer !== null) clearTimeout(timer);
    pendingArgs = args;
    timer = setTimeout(flush, ms);
  }

  return { call, flush, cancel };
}

/**
 * React 用。fn と ms が変わらない限り同じデバウンサーを返す（fn は useCallback などで安定させる）。
 * アンマウント時（や fn が変わったとき）に予約が残っていれば実行する（画面内の移動で書いた内容を失わないため）。
 */
export function useDebouncedCallback<T extends unknown[]>(fn: (...args: T) => void, ms: number): Debouncer<T> {
  const debouncer = useMemo(() => createDebouncer(fn, ms), [fn, ms]);
  useEffect(() => () => debouncer.flush(), [debouncer]);
  return debouncer;
}
