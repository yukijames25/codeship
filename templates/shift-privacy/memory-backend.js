// @ts-check
// テスト用のバックエンド。データはメモリの中だけに置く。

/** @typedef {import("./store.js").Backend} Backend */

/**
 * メモリの中だけに保存するバックエンドをつくる。
 * @returns {Backend}
 */
export function createMemoryBackend() {
  /** @type {import("./store.js").Workspace | null} */
  let workspace = null;
  /** @type {import("./store.js").StaffRow[]} */
  let staff = [];
  /** @type {import("./store.js").ShiftRow[]} */
  const shifts = [];

  return {
    async getWorkspace() {
      return workspace ? { ...workspace } : null;
    },
    async putWorkspace(w) {
      workspace = { ...w };
    },
    async listStaff() {
      return staff.map((row) => ({ ...row }));
    },
    async putStaff(rows) {
      for (const row of rows) {
        const index = staff.findIndex((s) => s.id === row.id);
        if (index >= 0) {
          staff[index] = { ...row };
        } else {
          staff.push({ ...row });
        }
      }
    },
    async listShifts() {
      return shifts.map((row) => ({ ...row }));
    },
    async putShift(row) {
      shifts.push({ ...row });
    },
    async replaceAll(w, rows) {
      workspace = { ...w };
      staff = rows.map((row) => ({ ...row }));
    },
  };
}
