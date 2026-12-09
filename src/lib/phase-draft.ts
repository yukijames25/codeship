import type { PhaseId } from "@/lib/content/phase";

// development.ts の APP_NO と同じ値。クライアントから development.ts を読むと
// content/phase.ts（node:fs を使う）まで束ねられるので、ここでは値を書く
const DRAFT_APP_NO = 1;

/** フェーズの下書きを localStorage にしまう key。ユーザー・アプリ・フェーズごとに分ける。 */
export function draftKey(userId: string, phase: PhaseId): string {
  return `codeship:phase-draft:${userId}:${DRAFT_APP_NO}:${phase}`;
}

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** 下書きを読む。無い・読めないときは null。 */
export function readDraft(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** 下書きを書く。書けなくても（容量・プライベートモードなど）例外にしない。 */
export function writeDraft(key: string, body: string): void {
  try {
    storage()?.setItem(key, body);
  } catch {
    // 下書きは補助なので、書けなくても画面は続ける
  }
}

/** 下書きを消す。消せなくても例外にしない。 */
export function clearDraft(key: string): void {
  try {
    storage()?.removeItem(key);
  } catch {
    // 同上
  }
}
