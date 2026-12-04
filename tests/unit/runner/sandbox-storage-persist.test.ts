import { describe, expect, it } from "vitest";
import { SANDBOX_STORAGE_MAX_CHARS } from "@/config/limits";
import {
  hasSandboxStorage,
  readSandboxStorage,
  sandboxStorageKey,
  writeSandboxStorage,
} from "@/lib/runner/sandbox-storage-persist";

function memStorage(initial: Record<string, string> = {}): Storage & { map: Map<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
  } as unknown as Storage & { map: Map<string, string> };
}

const throwing = {
  getItem() {
    throw new Error("blocked");
  },
  setItem() {
    throw new Error("blocked");
  },
  removeItem() {
    throw new Error("blocked");
  },
} as unknown as Storage;

const KEY = sandboxStorageKey("u1", "js-10-storage");

describe("sandboxStorageKey", () => {
  it("ユーザーと課題ごとのキー", () => {
    expect(KEY).toBe("codeship:sandbox-storage:u1:js-10-storage");
  });
  it("ユーザーか課題がちがえば別のキー（ほかの人・ほかの課題の中身は読まない）", () => {
    expect(sandboxStorageKey("u2", "js-10-storage")).not.toBe(KEY);
    expect(sandboxStorageKey("u1", "mini-03")).not.toBe(KEY);
    const s = memStorage();
    writeSandboxStorage(s, KEY, { a: "1" });
    expect(readSandboxStorage(s, sandboxStorageKey("u2", "js-10-storage"))).toEqual({});
    expect(readSandboxStorage(s, sandboxStorageKey("u1", "mini-03"))).toEqual({});
    expect(readSandboxStorage(s, KEY)).toEqual({ a: "1" });
  });
});

describe("readSandboxStorage", () => {
  it("無い → {}", () => {
    expect(readSandboxStorage(memStorage(), KEY)).toEqual({});
  });
  it("壊れた JSON・形ちがい → {}", () => {
    expect(readSandboxStorage(memStorage({ [KEY]: "{" }), KEY)).toEqual({});
    expect(readSandboxStorage(memStorage({ [KEY]: "[1]" }), KEY)).toEqual({});
    expect(readSandboxStorage(memStorage({ [KEY]: '{"a":1}' }), KEY)).toEqual({});
    expect(readSandboxStorage(memStorage({ [KEY]: "null" }), KEY)).toEqual({});
  });
  it("上限を超える中身 → {}", () => {
    const big = JSON.stringify({ a: "x".repeat(SANDBOX_STORAGE_MAX_CHARS) });
    expect(readSandboxStorage(memStorage({ [KEY]: big }), KEY)).toEqual({});
  });
  it("getItem が例外 → {}、null の storage → {}", () => {
    expect(readSandboxStorage(throwing, KEY)).toEqual({});
    expect(readSandboxStorage(null, KEY)).toEqual({});
  });
  it("壊れていないが学習者のコードが読めない中身（[object Object]）はそのまま返す", () => {
    expect(readSandboxStorage(memStorage({ [KEY]: '{"a":"[object Object]"}' }), KEY)).toEqual({ a: "[object Object]" });
  });
  it("キー __proto__ も自分のプロパティとして返す", () => {
    const r = readSandboxStorage(memStorage({ [KEY]: '{"__proto__":"x"}' }), KEY);
    expect(Object.keys(r)).toEqual(["__proto__"]);
    expect(Object.getPrototypeOf(r)).toBe(Object.prototype);
  });
});

describe("writeSandboxStorage", () => {
  it("中身を JSON で書き、読み戻せる", () => {
    const s = memStorage();
    writeSandboxStorage(s, KEY, { expenses: '[{"item":"パン"}]' });
    expect(JSON.parse(s.map.get(KEY) ?? "")).toEqual({ expenses: '[{"item":"パン"}]' });
    expect(readSandboxStorage(s, KEY)).toEqual({ expenses: '[{"item":"パン"}]' });
  });
  it("{} なら removeItem", () => {
    const s = memStorage({ [KEY]: '{"a":"1"}' });
    writeSandboxStorage(s, KEY, {});
    expect(s.map.has(KEY)).toBe(false);
  });
  it("setItem・removeItem が例外でも、null の storage でも投げない", () => {
    expect(() => writeSandboxStorage(throwing, KEY, { a: "1" })).not.toThrow();
    expect(() => writeSandboxStorage(throwing, KEY, {})).not.toThrow();
    expect(() => writeSandboxStorage(null, KEY, { a: "1" })).not.toThrow();
  });
});

describe("hasSandboxStorage", () => {
  it("読める中身が空でないときだけ true", () => {
    expect(hasSandboxStorage(memStorage(), KEY)).toBe(false);
    expect(hasSandboxStorage(memStorage({ [KEY]: "{}" }), KEY)).toBe(false);
    expect(hasSandboxStorage(memStorage({ [KEY]: "{" }), KEY)).toBe(false);
    expect(hasSandboxStorage(memStorage({ [KEY]: '{"a":"1"}' }), KEY)).toBe(true);
    expect(hasSandboxStorage(throwing, KEY)).toBe(false);
    expect(hasSandboxStorage(null, KEY)).toBe(false);
  });
});
