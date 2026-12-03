import { useCallback, useState, useSyncExternalStore } from "react";

// Browser-only helpers. No "use client" on purpose: server components may import
// the pure functions; only the hook needs a client component to call it.

export function lessonReadKey(userId: string, lessonId: string): string {
  return `codeship:lesson-read:${userId}:${lessonId}`;
}

export function isLessonRead(storage: Storage | null, userId: string, lessonId: string): boolean {
  try {
    return storage?.getItem(lessonReadKey(userId, lessonId)) === "1";
  } catch {
    return false;
  }
}

export function markLessonRead(storage: Storage | null, userId: string, lessonId: string): boolean {
  try {
    if (!storage) return false;
    storage.setItem(lessonReadKey(userId, lessonId), "1");
    return true;
  } catch {
    return false;
  }
}

function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

export function useLessonRead(
  userId: string,
  lessonId: string,
): { read: boolean; markRead: () => void } {
  // Server render and hydration use the server snapshot (false); the real value is read after mount.
  const stored = useSyncExternalStore(
    subscribe,
    () => isLessonRead(getStorage(), userId, lessonId),
    () => false,
  );
  const key = `${userId}:${lessonId}`;
  const [markedKey, setMarkedKey] = useState<string | null>(null);
  const markRead = useCallback(() => {
    markLessonRead(getStorage(), userId, lessonId);
    setMarkedKey(key); // update state even if the write failed
  }, [userId, lessonId, key]);
  return { read: stored || markedKey === key, markRead };
}
