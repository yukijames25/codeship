"use client";

import { useCallback, useSyncExternalStore } from "react";
import { isLessonRead, lessonReadKey, markLessonRead } from "./lesson-read";

const listeners = new Set<() => void>();
// Keys marked during this page session; fallback when storage writes fail.
const sessionRead = new Set<string>();

export function subscribeLessonRead(onChange: () => void): () => void {
  listeners.add(onChange);
  if (typeof window !== "undefined") window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    if (typeof window !== "undefined") window.removeEventListener("storage", onChange);
  };
}

export function notifyLessonRead(): void {
  for (const l of [...listeners]) l();
}

export function markLessonReadInSession(storage: Storage | null, userId: string, lessonId: string): void {
  markLessonRead(storage, userId, lessonId);
  sessionRead.add(lessonReadKey(userId, lessonId));
  notifyLessonRead();
}

export function readLessonState(storage: Storage | null, userId: string, lessonId: string): boolean {
  return sessionRead.has(lessonReadKey(userId, lessonId)) || isLessonRead(storage, userId, lessonId);
}

/** Test helper. */
export function resetLessonReadSession(): void {
  sessionRead.clear();
  listeners.clear();
}

function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function useLessonRead(
  userId: string,
  lessonId: string,
): { read: boolean; markRead: () => void } {
  // Server render and hydration use the server snapshot (false); the real value is read after mount.
  const read = useSyncExternalStore(
    subscribeLessonRead,
    () => readLessonState(getStorage(), userId, lessonId),
    () => false,
  );
  const markRead = useCallback(
    () => markLessonReadInSession(getStorage(), userId, lessonId),
    [userId, lessonId],
  );
  return { read, markRead };
}
