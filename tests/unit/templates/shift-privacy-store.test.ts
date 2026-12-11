import { describe, expect, it, vi } from "vitest";
import * as crypto_ from "../../../templates/shift-privacy/crypto.js";
import { createLocalBackend } from "../../../templates/shift-privacy/local-backend.js";
import { createMemoryBackend } from "../../../templates/shift-privacy/memory-backend.js";
import {
  addShift,
  addStaff,
  changePassphrase,
  listStaffNames,
  setupWorkspace,
  unlock,
} from "../../../templates/shift-privacy/store.js";

const FAST = 1000;
const PASS = "ひみつの合言葉";

/** Map を使った偽物の Storage */
function fakeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    storage: {
      getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    } as unknown as Storage,
  };
}

describe("shift-privacy store", () => {
  it("名前が戻り、バックエンドには名前も合言葉も無い", async () => {
    const backend = createMemoryBackend();
    const key = await setupWorkspace(backend, PASS, FAST);
    const row = await addStaff(backend, key, "  山田  ");
    await addShift(backend, { staffId: row.id, date: "2026-12-05", start: "09:00", end: "17:00" });
    expect(await listStaffNames(backend, key)).toEqual([{ id: row.id, name: "山田", claimed: false, mine: false }]);
    const all = JSON.stringify({
      w: await backend.getWorkspace(),
      s: await backend.listStaff(),
      h: await backend.listShifts(),
    });
    expect(all).not.toContain("山田");
    expect(all).not.toContain(PASS);
  });

  it("もう作ってあれば setupWorkspace は Error", async () => {
    const backend = createMemoryBackend();
    await setupWorkspace(backend, PASS, FAST);
    await expect(setupWorkspace(backend, PASS, FAST)).rejects.toThrow(Error);
  });

  it("unlock はちがう合言葉で null、合っていれば鍵", async () => {
    const backend = createMemoryBackend();
    await setupWorkspace(backend, PASS, FAST);
    expect(await unlock(backend, "ちがう")).toBeNull();
    expect(await unlock(backend, PASS)).not.toBeNull();
  });

  it("壊れた行が1つあっても他は読め、壊れた行は null", async () => {
    const backend = createMemoryBackend();
    const key = await setupWorkspace(backend, PASS, FAST);
    const a = await addStaff(backend, key, "山田");
    await backend.putStaff([{ id: "bad", nameEnc: "こわれた", keyVersion: 1 }]);
    const b = await addStaff(backend, key, "佐藤");
    const names = await listStaffNames(backend, key);
    expect(names).toEqual([
      { id: a.id, name: "山田", claimed: false, mine: false },
      { id: "bad", name: null, claimed: false, mine: false },
      { id: b.id, name: "佐藤", claimed: false, mine: false },
    ]);
  });

  it("空白だけの名前と、無い staffId のシフトは断る", async () => {
    const backend = createMemoryBackend();
    const key = await setupWorkspace(backend, PASS, FAST);
    await expect(addStaff(backend, key, "   ")).rejects.toThrow(Error);
    await expect(
      addShift(backend, { staffId: "none", date: "2026-12-05", start: "09:00", end: "17:00" }),
    ).rejects.toThrow(Error);
  });

  it("changePassphrase のあと、新しい合言葉で読め、古いのは null", async () => {
    const backend = createMemoryBackend();
    const key = await setupWorkspace(backend, PASS, FAST);
    await addStaff(backend, key, "山田");
    await addStaff(backend, key, "佐藤");
    const newKey = await changePassphrase(backend, key, "あたらしい合言葉", FAST);
    const names = await listStaffNames(backend, newKey);
    expect(names.map((n) => n.name)).toEqual(["山田", "佐藤"]);
    expect(await unlock(backend, PASS)).toBeNull();
    expect(await unlock(backend, "あたらしい合言葉")).not.toBeNull();
  });

  it("途中で失敗したら replaceAll は呼ばれず、古い合言葉で読める", async () => {
    const backend = createMemoryBackend();
    const key = await setupWorkspace(backend, PASS, FAST);
    await addStaff(backend, key, "山田");
    await addStaff(backend, key, "佐藤");
    const replaceSpy = vi.spyOn(backend, "replaceAll");
    const realEncrypt = crypto_.encryptText;
    let calls = 0;
    const spy = vi.spyOn(crypto_, "encryptText").mockImplementation(async (k, t) => {
      calls += 1;
      // store.js からの呼び出しだけ数える。1人目(1回目)は成功、2人目(2回目)で失敗
      if (calls === 2) throw new Error("暗号化に失敗");
      return realEncrypt(k, t);
    });
    try {
      await expect(changePassphrase(backend, key, "あたらしい", FAST)).rejects.toThrow();
    } finally {
      spy.mockRestore();
    }
    expect(calls).toBe(2);
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(await unlock(backend, PASS)).not.toBeNull();
    expect((await listStaffNames(backend, key)).map((n) => n.name)).toEqual(["山田", "佐藤"]);
  });

  it("createLocalBackend は prefix 付きのキーで入れ、作り直しても読める", async () => {
    const { map, storage } = fakeStorage();
    const backend = createLocalBackend(storage);
    const key = await setupWorkspace(backend, PASS, FAST);
    await addStaff(backend, key, "山田");
    expect([...map.keys()].every((k) => k.startsWith("shift-privacy:"))).toBe(true);
    expect(map.size).toBeGreaterThan(0);
    const again = createLocalBackend(storage);
    const key2 = await unlock(again, PASS);
    expect(key2).not.toBeNull();
    expect((await listStaffNames(again, key2 as CryptoKey)).map((n) => n.name)).toEqual(["山田"]);
  });

  it("unlock は空・空白だけの合言葉と、未設定のワークスペースで null", async () => {
    const empty = createMemoryBackend();
    expect(await unlock(empty, PASS)).toBeNull();
    const backend = createMemoryBackend();
    await setupWorkspace(backend, PASS, FAST);
    expect(await unlock(backend, "")).toBeNull();
    expect(await unlock(backend, "   ")).toBeNull();
  });

  it("読めない行があると changePassphrase は id つきの Error で断り、何も変えない", async () => {
    const backend = createMemoryBackend();
    const key = await setupWorkspace(backend, PASS, FAST);
    await addStaff(backend, key, "山田");
    await backend.putStaff([{ id: "bad-row", nameEnc: "こわれた", keyVersion: 1 }]);
    const replaceSpy = vi.spyOn(backend, "replaceAll");
    await expect(changePassphrase(backend, key, "あたらしい", FAST)).rejects.toThrow(/bad-row/);
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(await unlock(backend, PASS)).not.toBeNull();
    expect((await listStaffNames(backend, key))[0].name).toBe("山田");
  });

  it("まちがった oldKey では changePassphrase は Error", async () => {
    const backend = createMemoryBackend();
    await setupWorkspace(backend, PASS, FAST);
    const other = await crypto_.deriveKey("べつ", crypto_.newSalt(), FAST);
    await expect(changePassphrase(backend, other, "あたらしい", FAST)).rejects.toThrow(Error);
  });

  it("Storage への書きこみが replaceAll で失敗しても、古い合言葉で全員読める", async () => {
    const { storage } = fakeStorage();
    const backend = createLocalBackend(storage);
    const key = await setupWorkspace(backend, PASS, FAST);
    await addStaff(backend, key, "山田");
    await addStaff(backend, key, "佐藤");
    // 書きこみはすべて容量いっぱいで失敗する、という想定（replaceAll は 1 回の setItem のはず）
    const realSet = storage.setItem.bind(storage);
    let attempts = 0;
    storage.setItem = () => {
      attempts += 1;
      throw new Error("QuotaExceeded");
    };
    await expect(changePassphrase(backend, key, "あたらしい", FAST)).rejects.toThrow("QuotaExceeded");
    expect(attempts).toBe(1); // 書きこみは 1 回だけ。半端な状態にならない
    storage.setItem = realSet;
    const again = await unlock(createLocalBackend(storage), PASS);
    expect(again).not.toBeNull();
    const names = await listStaffNames(createLocalBackend(storage), again as CryptoKey);
    expect(names.map((n) => n.name)).toEqual(["山田", "佐藤"]);
  });

  it("合言葉を変えると keyVersion が 1 増え、全員の行が同じ番号になる", async () => {
    const backend = createMemoryBackend();
    const key = await setupWorkspace(backend, PASS, FAST);
    expect((await backend.getWorkspace())?.keyVersion).toBe(1);
    await addStaff(backend, key, "山田");
    const key2 = await changePassphrase(backend, key, "あたらしい合言葉", FAST);
    expect((await backend.getWorkspace())?.keyVersion).toBe(2);
    expect((await backend.listStaff()).map((r) => r.keyVersion)).toEqual([2]);
    expect((await addStaff(backend, key2, "佐藤")).keyVersion).toBe(2);
  });

  it("変更前の古い鍵では addStaff できない", async () => {
    const backend = createMemoryBackend();
    const key = await setupWorkspace(backend, PASS, FAST);
    await changePassphrase(backend, key, "あたらしい合言葉", FAST);
    await expect(addStaff(backend, key, "佐藤")).rejects.toThrow();
    expect(await backend.listStaff()).toEqual([]);
  });
});
