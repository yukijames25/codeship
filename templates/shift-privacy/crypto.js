// @ts-check
// シフト表の「名前」をブラウザの中で暗号化・復号するためのライブラリ。
// 合言葉も鍵も、サーバー（バックエンド）には送らない。

/** 鍵づくり（PBKDF2）をくり返す回数の既定値。本番では変えない（setupWorkspace などに iterations を渡さない） */
export const DEFAULT_ITERATIONS = 600000;

/** 合言葉が合っているかを調べるための、決まった文字列 */
export const VERIFIER_TEXT = "codeship-shift-ok";

const SALT_BYTES = 16;
const MIN_ITERATIONS = 1000;
const MAX_ITERATIONS = 10000000;
const IV_BYTES = 12;
const VERSION = "v1";

/** 復号に失敗したときに投げるエラー */
export class DecryptError extends Error {
  /** @param {string} [message] */
  constructor(message = "復号できませんでした") {
    super(message);
    this.name = "DecryptError";
  }
}

/**
 * バイト列を base64 の文字列に変える。
 * @param {Uint8Array} bytes
 * @returns {string}
 */
function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/**
 * base64 の文字列をバイト列に戻す。base64 でなければ DecryptError。
 * @param {string} text
 * @returns {Uint8Array<ArrayBuffer>}
 */
function base64ToBytes(text) {
  let binary;
  try {
    binary = atob(text);
  } catch {
    throw new DecryptError("base64 として読めません");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * 鍵づくりに使う、ランダムな salt（16 バイト）を base64 で返す。
 * @returns {string}
 */
export function newSalt() {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  return bytesToBase64(salt);
}

/**
 * 合言葉と salt から、暗号用の鍵（AES-GCM）をつくる。
 * 合言葉は、前後の空白を取ってから NFC に正規化して使う（設定・入力・変更のすべてがここを通る）。
 * 鍵は取り出せない（extractable: false）。
 * 合言葉が空（空白だけも含む）、salt が 16 バイトでない、回数が 1000 以上 10000000 以下の整数でない場合は Error。
 * @param {string} passphrase 合言葉
 * @param {string} saltB64 base64 の salt
 * @param {number} [iterations] くり返し回数（既定は 600000）。学習者のコードでは渡さないこと。小さい値はテスト専用
 * @returns {Promise<CryptoKey>}
 */
export async function deriveKey(passphrase, saltB64, iterations = DEFAULT_ITERATIONS) {
  const trimmed = (passphrase ?? "").trim();
  if (!trimmed) {
    throw new Error("合言葉が空です");
  }
  if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw new Error(`くり返し回数は ${MIN_ITERATIONS} 以上 ${MAX_ITERATIONS} 以下の整数にしてください`);
  }
  /** @type {Uint8Array<ArrayBuffer> | null} */
  let salt = null;
  try {
    salt = base64ToBytes(saltB64);
  } catch {
    salt = null;
  }
  if (!salt || salt.length !== SALT_BYTES) {
    throw new Error("salt は 16 バイトにしてください");
  }
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(trimmed.normalize("NFC")),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations,
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * 文字列を暗号化し、`v1.<iv>.<暗号文>` の形で返す。
 * iv は毎回あたらしく作る。
 * @param {CryptoKey} key deriveKey で作った鍵
 * @param {string} text 暗号化したい文字列
 * @returns {Promise<string>}
 */
export async function encryptText(key, text) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(text),
  );
  const ct = bytesToBase64(new Uint8Array(encrypted));
  return `${VERSION}.${bytesToBase64(iv)}.${ct}`;
}

/**
 * `v1.<iv>.<暗号文>` を復号して文字列に戻す。
 * 形がちがう・改ざん・鍵がちがうなど、失敗はすべて DecryptError。
 * @param {CryptoKey} key deriveKey で作った鍵
 * @param {string} payload encryptText が返した文字列
 * @returns {Promise<string>}
 */
export async function decryptText(key, payload) {
  const parts = String(payload).split(".");
  if (parts.length !== 3 || parts[0] !== VERSION) {
    throw new DecryptError("形式がちがいます");
  }
  const iv = base64ToBytes(parts[1]);
  const ct = base64ToBytes(parts[2]);
  if (iv.length !== IV_BYTES) {
    throw new DecryptError("iv の長さがちがいます");
  }
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    return new TextDecoder().decode(plain);
  } catch {
    throw new DecryptError();
  }
}

/**
 * 合言葉の確認用に、決まった文字列を暗号化して返す。
 * @param {CryptoKey} key
 * @returns {Promise<string>}
 */
export function makeVerifier(key) {
  return encryptText(key, VERIFIER_TEXT);
}

/**
 * verifier を復号できて、中身が VERIFIER_TEXT なら true。
 * 失敗しても例外は投げず、false を返す。
 * @param {CryptoKey} key
 * @param {string} verifier makeVerifier が返した文字列
 * @returns {Promise<boolean>}
 */
export async function checkPassphrase(key, verifier) {
  try {
    return (await decryptText(key, verifier)) === VERIFIER_TEXT;
  } catch {
    return false;
  }
}
