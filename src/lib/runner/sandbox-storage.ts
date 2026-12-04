import { SANDBOX_STORAGE_MAX_CHARS, SANDBOX_STORAGE_MAX_KEYS } from "@/config/limits";

/** iframe の中の localStorage の代わりの中身（キー → 文字列） */
export type SandboxStorage = Record<string, string>;

/** ふつうのオブジェクト（プロトタイプが Object.prototype か null）で、値がすべて文字列で、キーが SANDBOX_STORAGE_MAX_KEYS 個以下、キーと値の文字数の合計が SANDBOX_STORAGE_MAX_CHARS 以下 */
export function isSandboxStorage(v: unknown): v is SandboxStorage {
  if (v === null || typeof v !== "object") return false;
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return false;
  const keys = Object.keys(v);
  if (keys.length > SANDBOX_STORAGE_MAX_KEYS) return false;
  let chars = 0;
  for (const k of keys) {
    const value = (v as Record<string, unknown>)[k];
    if (typeof value !== "string") return false;
    chars += k.length + value.length;
    if (chars > SANDBOX_STORAGE_MAX_CHARS) return false;
  }
  return true;
}

/** 中身の写し（キー __proto__ も自分のプロパティとして写す） */
export function copySandboxStorage(v: SandboxStorage): SandboxStorage {
  return Object.fromEntries(Object.entries(v));
}
