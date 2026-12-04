// Pure helpers, no React: safe to import from server and client components.
// The hook lives in use-lesson-read.ts.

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
