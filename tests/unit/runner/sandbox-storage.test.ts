import { describe, expect, test } from "vitest";
import { SANDBOX_STORAGE_MAX_CHARS, SANDBOX_STORAGE_MAX_KEYS } from "@/config/limits";
import { isSandboxStorage } from "@/lib/runner/sandbox-storage";

describe("isSandboxStorage", () => {
  test("ふつうのオブジェクトで値がすべて文字列なら通す", () => {
    expect(isSandboxStorage({})).toBe(true);
    expect(isSandboxStorage({ a: "1" })).toBe(true);
    const bare = Object.create(null) as Record<string, string>;
    bare.a = "1";
    bare.b = "";
    expect(isSandboxStorage(bare)).toBe(true);
  });

  test("オブジェクトでないもの・文字列でない値・ふつうでないオブジェクトを落とす", () => {
    expect(isSandboxStorage(null)).toBe(false);
    expect(isSandboxStorage(undefined)).toBe(false);
    expect(isSandboxStorage("a")).toBe(false);
    expect(isSandboxStorage([])).toBe(false);
    expect(isSandboxStorage(["1"])).toBe(false);
    expect(isSandboxStorage({ a: 1 })).toBe(false);
    expect(isSandboxStorage({ a: null })).toBe(false);
    expect(isSandboxStorage(new Map())).toBe(false);
    expect(isSandboxStorage(new Date())).toBe(false);
  });

  test("キーの数の上限", () => {
    const ok: Record<string, string> = {};
    for (let i = 0; i < SANDBOX_STORAGE_MAX_KEYS; i++) ok[`k${i}`] = "";
    expect(isSandboxStorage(ok)).toBe(true);
    expect(isSandboxStorage({ ...ok, extra: "" })).toBe(false);
    expect(SANDBOX_STORAGE_MAX_KEYS).toBe(200);
  });

  test("キーと値の文字数の合計の上限", () => {
    expect(SANDBOX_STORAGE_MAX_CHARS).toBe(100_000);
    expect(isSandboxStorage({ a: "x".repeat(SANDBOX_STORAGE_MAX_CHARS - 1) })).toBe(true);
    expect(isSandboxStorage({ a: "x".repeat(SANDBOX_STORAGE_MAX_CHARS) })).toBe(false);
    expect(isSandboxStorage({ a: "x".repeat(50_000), b: "x".repeat(49_998) })).toBe(true);
    expect(isSandboxStorage({ a: "x".repeat(50_000), b: "x".repeat(49_999) })).toBe(false);
  });

  test("キー __proto__ を持つ中身も、自分のプロパティとして見る", () => {
    const v = JSON.parse('{"__proto__": "1"}') as unknown;
    expect(isSandboxStorage(v)).toBe(true);
    expect(isSandboxStorage(JSON.parse('{"__proto__": 1}'))).toBe(false);
  });
});
