import { copySandboxStorage, isSandboxStorage, type SandboxStorage } from "@/lib/runner/sandbox-storage";

// React を使わない純粋な関数だけ（サーバーとクライアントのどちらから読み込んでもよい）。フックは use-sandbox-storage.ts。
// 本物の localStorage に読み書きするのは、課題画面の「実行」の中身のこのキーだけ。読み書きは必ず try/catch。

export function sandboxStorageKey(userId: string, assignmentId: string): string {
  return `codeship:sandbox-storage:${userId}:${assignmentId}`;
}

/** 無い・読めない・JSON でない・isSandboxStorage でない → {} */
export function readSandboxStorage(storage: Storage | null, key: string): SandboxStorage {
  try {
    const raw = storage?.getItem(key);
    if (typeof raw !== "string") return {};
    const v: unknown = JSON.parse(raw);
    return isSandboxStorage(v) ? copySandboxStorage(v) : {};
  } catch {
    return {};
  }
}

/** 空のオブジェクトなら removeItem。例外は飲み込む */
export function writeSandboxStorage(storage: Storage | null, key: string, items: SandboxStorage): void {
  try {
    if (!storage) return;
    if (Object.keys(items).length === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(items));
  } catch {
    // 書けない（プライベートモード・容量いっぱい・使えない設定）ときは、保存しないだけ
  }
}

/** readSandboxStorage が空でない */
export function hasSandboxStorage(storage: Storage | null, key: string): boolean {
  return Object.keys(readSandboxStorage(storage, key)).length > 0;
}
