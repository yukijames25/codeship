// @ts-check
// 暗号化した名前を、バックエンドに保存する層。
// 合言葉と鍵はバックエンドに渡さない。渡すのは salt・回数・verifier・暗号文・日時だけ。

import {
  DEFAULT_ITERATIONS,
  DecryptError,
  checkPassphrase,
  decryptText,
  deriveKey,
  encryptText,
  makeVerifier,
  newSalt,
} from "./crypto.js";

/**
 * @typedef {{ salt: string, iterations: number, verifier: string }} Workspace
 * @typedef {{ id: string, nameEnc: string }} StaffRow
 * @typedef {{ id: string, staffId: string, date: string, start: string, end: string }} ShiftRow
 */

/**
 * バックエンドの約束。保存先（メモリ・localStorage・サーバーなど）はこの形に合わせる。
 * @typedef {object} Backend
 * @property {() => Promise<Workspace | null>} getWorkspace
 * @property {(w: Workspace) => Promise<void>} putWorkspace
 * @property {() => Promise<StaffRow[]>} listStaff
 * @property {(rows: StaffRow[]) => Promise<void>} putStaff 渡した行を足す（同じ id は上書き）
 * @property {() => Promise<ShiftRow[]>} listShifts
 * @property {(row: ShiftRow) => Promise<void>} putShift
 * @property {(w: Workspace, staff: StaffRow[]) => Promise<void>} replaceAll 合言葉の変更用。一度に置きかえる
 */

/**
 * はじめて合言葉を決める。もうあれば Error。鍵を返す。
 * @param {Backend} backend
 * @param {string} passphrase 合言葉
 * @param {number} [iterations] 鍵づくりの回数
 * @returns {Promise<CryptoKey>}
 */
export async function setupWorkspace(backend, passphrase, iterations = DEFAULT_ITERATIONS) {
  if (await backend.getWorkspace()) {
    throw new Error("すでに合言葉が決まっています");
  }
  const salt = newSalt();
  const key = await deriveKey(passphrase, salt, iterations);
  const verifier = await makeVerifier(key);
  await backend.putWorkspace({ salt, iterations, verifier });
  return key;
}

/**
 * 合言葉で鍵をつくり、合っていれば鍵を返す。ちがえば（まだ未設定でも）null。
 * @param {Backend} backend
 * @param {string} passphrase 合言葉
 * @returns {Promise<CryptoKey | null>}
 */
export async function unlock(backend, passphrase) {
  if (!passphrase || !passphrase.trim()) {
    return null;
  }
  const workspace = await backend.getWorkspace();
  if (!workspace) {
    return null;
  }
  const key = await deriveKey(passphrase, workspace.salt, workspace.iterations);
  const ok = await checkPassphrase(key, workspace.verifier);
  return ok ? key : null;
}

/**
 * 名前を暗号化して保存する。前後の空白は除く。空なら Error。
 * @param {Backend} backend
 * @param {CryptoKey} key
 * @param {string} name 名前
 * @returns {Promise<StaffRow>}
 */
export async function addStaff(backend, key, name) {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("名前が空です");
  }
  const row = { id: crypto.randomUUID(), nameEnc: await encryptText(key, trimmed) };
  await backend.putStaff([row]);
  return row;
}

/**
 * 全員の名前を復号して返す。読めない行は name が null。
 * @param {Backend} backend
 * @param {CryptoKey} key
 * @returns {Promise<{ id: string, name: string | null }[]>}
 */
export async function listStaffNames(backend, key) {
  const rows = await backend.listStaff();
  const result = [];
  for (const row of rows) {
    try {
      result.push({ id: row.id, name: await decryptText(key, row.nameEnc) });
    } catch (error) {
      if (!(error instanceof DecryptError)) {
        throw error;
      }
      result.push({ id: row.id, name: null });
    }
  }
  return result;
}

/**
 * シフトを保存する。staffId がいなければ Error。
 * @param {Backend} backend
 * @param {Omit<ShiftRow, "id">} row
 * @returns {Promise<ShiftRow>}
 */
export async function addShift(backend, row) {
  const staff = await backend.listStaff();
  if (!staff.some((s) => s.id === row.staffId)) {
    throw new Error("その staffId の人がいません");
  }
  const shift = { ...row, id: crypto.randomUUID() };
  await backend.putShift(shift);
  return shift;
}

/**
 * 合言葉を変える。全員の名前を新しい鍵で作り直してから、replaceAll を1回だけ呼ぶ。
 * 途中で失敗したら、バックエンドは何も変わらない。
 * 読めない行があるときは、その id を並べた Error を投げる（何も変えない）。
 * oldKey がいまの合言葉の鍵でなければ Error。
 * 注意: 変更の最中に addStaff すると、その行は失われることがある（1 タブでの利用が前提）。
 * @param {Backend} backend
 * @param {CryptoKey} oldKey いまの鍵
 * @param {string} newPassphrase あたらしい合言葉
 * @param {number} [iterations] 鍵づくりの回数
 * @returns {Promise<CryptoKey>}
 */
export async function changePassphrase(backend, oldKey, newPassphrase, iterations = DEFAULT_ITERATIONS) {
  const workspace = await backend.getWorkspace();
  if (!workspace || !(await checkPassphrase(oldKey, workspace.verifier))) {
    throw new Error("いまの鍵がまちがっています");
  }
  const salt = newSalt();
  const newKey = await deriveKey(newPassphrase, salt, iterations);
  const verifier = await makeVerifier(newKey);
  const oldRows = await backend.listStaff();
  const unreadable = (await listStaffNames(backend, oldKey)).filter((n) => n.name === null);
  if (unreadable.length > 0) {
    throw new Error(`読めない行があります: ${unreadable.map((n) => n.id).join(", ")}`);
  }
  const newRows = [];
  for (const row of oldRows) {
    const name = await decryptText(oldKey, row.nameEnc);
    newRows.push({ id: row.id, nameEnc: await encryptText(newKey, name) });
  }
  await backend.replaceAll({ salt, iterations, verifier }, newRows);
  return newKey;
}
