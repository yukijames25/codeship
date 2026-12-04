// @ts-check
// localStorage（または同じ形の Storage）に保存するバックエンド。
// 中身は salt・verifier・暗号化した名前・シフトの日時だけ。

/** @typedef {import("./store.js").Backend} Backend */

/**
 * Storage から JSON を読む。無ければ fallback を返す。
 * @param {Storage} storage
 * @param {string} name
 * @param {any} fallback
 * @returns {any}
 */
function readJson(storage, name, fallback) {
  const text = storage.getItem(name);
  return text === null ? fallback : JSON.parse(text);
}

/**
 * Storage に保存するバックエンドをつくる。キーには prefix がつく。
 * @param {Storage} storage localStorage など
 * @param {string} [prefix] キーの先頭につける文字列
 * @returns {Backend}
 */
export function createLocalBackend(storage, prefix = "shift-privacy:") {
  const keyWorkspace = `${prefix}workspace`;
  const keyStaff = `${prefix}staff`;
  const keyShifts = `${prefix}shifts`;

  /** @param {string} name @param {unknown} value */
  function write(name, value) {
    storage.setItem(name, JSON.stringify(value));
  }

  return {
    async getWorkspace() {
      return readJson(storage, keyWorkspace, null);
    },
    async putWorkspace(w) {
      write(keyWorkspace, w);
    },
    async listStaff() {
      return readJson(storage, keyStaff, []);
    },
    async putStaff(rows) {
      /** @type {import("./store.js").StaffRow[]} */
      const current = readJson(storage, keyStaff, []);
      for (const row of rows) {
        const index = current.findIndex((s) => s.id === row.id);
        if (index >= 0) {
          current[index] = row;
        } else {
          current.push(row);
        }
      }
      write(keyStaff, current);
    },
    async listShifts() {
      return readJson(storage, keyShifts, []);
    },
    async putShift(row) {
      const current = readJson(storage, keyShifts, []);
      current.push(row);
      write(keyShifts, current);
    },
    async replaceAll(w, rows) {
      write(keyWorkspace, w);
      write(keyStaff, rows);
    },
  };
}
