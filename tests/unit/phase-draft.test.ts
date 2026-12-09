import { afterEach, describe, expect, it, vi } from "vitest";
import { clearDraft, draftKey, readDraft, writeDraft } from "@/lib/phase-draft";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
  };
}

const throwing = {
  getItem() {
    throw new Error("x");
  },
  setItem() {
    throw new Error("x");
  },
  removeItem() {
    throw new Error("x");
  },
} as unknown as Storage;

afterEach(() => vi.unstubAllGlobals());

describe("phase-draft", () => {
  it("書いて読んで消せる", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    const key = draftKey("u1", "plan");
    expect(readDraft(key)).toBeNull();
    writeDraft(key, "# 企画\n下書き");
    expect(readDraft(key)).toBe("# 企画\n下書き");
    clearDraft(key);
    expect(readDraft(key)).toBeNull();
  });

  it("localStorage が例外を出しても例外にならない", () => {
    vi.stubGlobal("localStorage", throwing);
    const key = draftKey("u1", "plan");
    expect(() => writeDraft(key, "x")).not.toThrow();
    expect(readDraft(key)).toBeNull();
    expect(() => clearDraft(key)).not.toThrow();

    // localStorage そのものが無いとき（サーバー・古い環境）も同じ
    vi.stubGlobal("localStorage", undefined);
    expect(readDraft(key)).toBeNull();
    expect(() => writeDraft(key, "x")).not.toThrow();
    expect(() => clearDraft(key)).not.toThrow();
  });

  it("ユーザーとフェーズで key が分かれる", () => {
    expect(draftKey("u1", "plan")).toBe("codeship:phase-draft:u1:1:plan");
    const keys = new Set([
      draftKey("u1", "plan"),
      draftKey("u2", "plan"),
      draftKey("u1", "requirements"),
      draftKey("u2", "requirements"),
    ]);
    expect(keys.size).toBe(4);

    vi.stubGlobal("localStorage", memoryStorage());
    writeDraft(draftKey("u1", "plan"), "A");
    expect(readDraft(draftKey("u2", "plan"))).toBeNull();
    expect(readDraft(draftKey("u1", "design"))).toBeNull();
  });
});
