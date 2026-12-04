"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { SandboxStorage } from "@/lib/runner/sandbox-storage";
import {
  hasSandboxStorage,
  readSandboxStorage,
  sandboxStorageKey,
  writeSandboxStorage,
} from "@/lib/runner/sandbox-storage-persist";

const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  // 別のタブで書き換えたときも知る
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function notify(): void {
  for (const l of [...listeners]) l();
}

function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// 描画のたびに中身（最大 100,000 文字）の JSON を読み直さないよう、生の文字列が前と同じなら前の答えを使う
let cached: { key: string; raw: string | null; has: boolean } | null = null;

function savedSnapshot(key: string): boolean {
  const storage = getStorage();
  let raw: string | null = null;
  try {
    raw = storage?.getItem(key) ?? null;
  } catch {
    raw = null;
  }
  if (cached && cached.key === key && cached.raw === raw) return cached.has;
  const has = raw !== null && hasSandboxStorage(storage, key);
  cached = { key, raw, has };
  return has;
}

/**
 * 課題画面の「実行」で使う iframe の localStorage の中身を、本物の localStorage に残す（ユーザーと課題ごと）。
 * hasSaved は、サーバーの描画と hydration では false（本物の値はマウントのあとに読む）。
 */
export function useSandboxStorage(
  userId: string,
  assignmentId: string,
): {
  hasSaved: boolean;
  read: () => SandboxStorage;
  write: (items: SandboxStorage) => void;
  clear: () => void;
} {
  const key = sandboxStorageKey(userId, assignmentId);
  const hasSaved = useSyncExternalStore(
    subscribe,
    () => savedSnapshot(key),
    () => false,
  );
  const read = useCallback(() => readSandboxStorage(getStorage(), key), [key]);
  const write = useCallback(
    (items: SandboxStorage) => {
      writeSandboxStorage(getStorage(), key, items);
      notify();
    },
    [key],
  );
  const clear = useCallback(() => {
    writeSandboxStorage(getStorage(), key, {});
    notify();
  }, [key]);
  return { hasSaved, read, write, clear };
}
