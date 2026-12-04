import { describe, expect, it } from "vitest";
import {
  DEFAULT_ITERATIONS,
  DecryptError,
  VERIFIER_TEXT,
  checkPassphrase,
  decryptText,
  deriveKey,
  encryptText,
  makeVerifier,
  newSalt,
} from "../../../templates/shift-privacy/crypto.js";

// テストを速くするため、鍵づくりの回数は 1000 にする
const FAST = 1000;

async function makeKey(passphrase = "ひみつの合言葉", salt = newSalt()) {
  return deriveKey(passphrase, salt, FAST);
}

describe("shift-privacy crypto", () => {
  it("日本語・絵文字・長い名前が往復する", async () => {
    const key = await makeKey();
    for (const text of ["山田 花子", "🍣すし", "あ".repeat(200)]) {
      const payload = await encryptText(key, text);
      expect(await decryptText(key, payload)).toBe(text);
    }
  });

  it("同じ名前でも暗号文が毎回ちがう", async () => {
    const key = await makeKey();
    const a = await encryptText(key, "山田 花子");
    const b = await encryptText(key, "山田 花子");
    expect(a).not.toBe(b);
  });

  it("形は v1.<iv>.<ct> で、iv は 12 バイト", async () => {
    const key = await makeKey();
    const parts = (await encryptText(key, "山田")).split(".");
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe("v1");
    expect(atob(parts[1])).toHaveLength(12);
    expect(parts[2].length).toBeGreaterThan(0);
  });

  it("ちがう合言葉の鍵では DecryptError", async () => {
    const salt = newSalt();
    const key = await makeKey("あっている", salt);
    const other = await makeKey("まちがい", salt);
    const payload = await encryptText(key, "山田");
    await expect(decryptText(other, payload)).rejects.toBeInstanceOf(DecryptError);
  });

  it("改ざん（暗号文の1文字を変える）・v1 でない・base64 でない・部分が足りないものは DecryptError", async () => {
    const key = await makeKey();
    const payload = await encryptText(key, "山田");
    const [version, iv, ct] = payload.split(".");
    const flipped = (ct[0] === "A" ? "B" : "A") + ct.slice(1);
    const bad = [
      `${version}.${iv}.${flipped}`,
      `v2.${iv}.${ct}`,
      `v1.!!!.${ct}`,
      `v1.${iv}.***`,
      `v1.${iv}`,
      "",
      "v1",
    ];
    for (const text of bad) {
      await expect(decryptText(key, text)).rejects.toBeInstanceOf(DecryptError);
    }
  });

  it("checkPassphrase は正しい合言葉で true、ちがう合言葉で false（投げない）", async () => {
    const salt = newSalt();
    const key = await makeKey("あっている", salt);
    const other = await makeKey("まちがい", salt);
    const verifier = await makeVerifier(key);
    expect(await checkPassphrase(key, verifier)).toBe(true);
    expect(await checkPassphrase(other, verifier)).toBe(false);
    expect(await checkPassphrase(key, "でたらめ")).toBe(false);
    expect(await decryptText(key, verifier)).toBe(VERIFIER_TEXT);
  });

  it("鍵は取り出せない（extractable が false）", async () => {
    const key = await makeKey();
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", key)).rejects.toThrow();
  });

  it("空の合言葉は deriveKey が断る", async () => {
    await expect(deriveKey("", newSalt(), FAST)).rejects.toThrow();
  });

  it("newSalt は 16 バイトの base64 で毎回ちがう", () => {
    const salt = newSalt();
    expect(atob(salt)).toHaveLength(16);
    expect(newSalt()).not.toBe(salt);
  });

  it("回数の既定は 600000", () => {
    expect(DEFAULT_ITERATIONS).toBe(600000);
  });
});

describe("deriveKey の入力チェック", () => {
  it("NFC と NFD の「が」から同じ鍵ができる", async () => {
    const salt = newSalt();
    const nfc = await deriveKey("が", salt, FAST);
    const nfd = await deriveKey("が", salt, FAST);
    const payload = await encryptText(nfd, "山田");
    expect(await decryptText(nfc, payload)).toBe("山田");
    const payload2 = await encryptText(nfc, "佐藤");
    expect(await decryptText(nfd, payload2)).toBe("佐藤");
  });

  it("前後の空白があってもなくても、同じ鍵ができる", async () => {
    const salt = newSalt();
    const plain = await deriveKey("abcdefghijkl", salt, FAST);
    const spaced = await deriveKey("  abcdefghijkl\u3000\n", salt, FAST);
    const payload = await encryptText(spaced, "山田");
    expect(await decryptText(plain, payload)).toBe("山田");
    const payload2 = await encryptText(plain, "佐藤");
    expect(await decryptText(spaced, payload2)).toBe("佐藤");
  });

  it("空白だけの合言葉は deriveKey が断る", async () => {
    await expect(deriveKey("   ", newSalt(), FAST)).rejects.toThrow(Error);
  });

  it("salt が 16 バイトでなければ Error", async () => {
    const short = btoa("12345678");
    await expect(deriveKey("a", short, FAST)).rejects.toThrow(Error);
    await expect(deriveKey("a", "!!!", FAST)).rejects.toThrow(Error);
  });

  it("iterations が整数で 1000 以上でなければ Error", async () => {
    const salt = newSalt();
    for (const bad of [999, 0, -1, 1000.5, Number.NaN]) {
      await expect(deriveKey("a", salt, bad)).rejects.toThrow(Error);
    }
    await expect(deriveKey("a", salt, 1000)).resolves.toBeDefined();
  });
});

describe("deriveKey の上限と salt", () => {
  it("iterations が 10000000 を超えたら Error", async () => {
    await expect(deriveKey("a", newSalt(), 10000001)).rejects.toThrow(Error);
  });

  it("base64 でない salt は DecryptError ではなく普通の Error", async () => {
    const error = await deriveKey("a", "!!!", FAST).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(DecryptError);
  });
});
