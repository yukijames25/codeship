import { useSyncExternalStore } from "react";

function subscribe(): () => void {
  return () => {};
}

/**
 * hydrate が終わっていれば true。server の描画と hydrate の間は false。
 * 時刻で中身が変わる表示を、server と browser でずらさないために使う（effect の中で setState しない）
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
