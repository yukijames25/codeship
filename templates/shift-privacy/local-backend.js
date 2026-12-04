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
  // workspace と staff は 1 つのキーにまとめる。
  // こうすると replaceAll が setItem 1 回で済み、途中で失敗しても半端にならない。
  const keyCore = `${prefix}core`;
  const keyShifts = `${prefix}shifts`;

  /**
   * workspace と staff をまとめて読む。
   * @returns {{ workspace: import("./store.js").Workspace | null, staff: import("./store.js").StaffRow[] }}
   */
  function readCore() {
    return readJson(storage, keyCore, { workspace: null, staff: [] });
  }

  /** @param {string} name @param {unknown} value */
  function write(name, value) {
    storage.setItem(name, JSON.stringify(value));
  }

  return {
    async getWorkspace() {
      return readCore().workspace;
    },
    async putWorkspace(w) {
      write(keyCore, { ...readCore(), workspace: w });
    },
    async listStaff() {
      return readCore().staff;
    },
    async putStaff(rows) {
      const core = readCore();
      for (const row of rows) {
        const index = core.staff.findIndex((s) => s.id === row.id);
        if (index >= 0) {
          core.staff[index] = row;
        } else {
          core.staff.push(row);
        }
      }
      write(keyCore, core);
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
      write(keyCore, { workspace: w, staff: rows });
    },
  };
}
