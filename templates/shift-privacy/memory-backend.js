// @ts-check
// テスト用のバックエンド。データはメモリの中だけに置く。学習者の lib/ には入れない。
// 決まりを1か所にするため、Map の上の Storage に createLocalBackend をかぶせる。

import { createLocalBackend } from "./local-backend.js";

/** @typedef {import("./local-backend.js").LocalExtra} LocalExtra */
/** @typedef {import("./store.js").Backend} Backend */

/**
 * Map を使った Storage。
 * @returns {Storage}
 */
function mapStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return /** @type {Storage} */ (
    /** @type {unknown} */ ({
      getItem(/** @type {string} */ k) {
        const v = map.get(k);
        return v === undefined ? null : v;
      },
      setItem(/** @type {string} */ k, /** @type {string} */ v) {
        map.set(k, String(v));
      },
      removeItem(/** @type {string} */ k) {
        map.delete(k);
      },
    })
  );
}

const PREFIX = "memory:";

/**
 * メモリの中だけに保存するバックエンドをつくる。
 * @param {{ role?: "manager" | "member", staffId?: string | null, now?: () => Date }} [options]
 *   role と staffId は、はじめの役とえらんだ名前。now はテスト用の時計。
 * @returns {Omit<Backend, "listShifts"> & LocalExtra & { __setMe: (role: "manager" | "member", staffId: string | null) => void }}
 */
export function createMemoryBackend({ role = "manager", staffId = null, now } = {}) {
  const storage = mapStorage();
  /**
   * @param {"manager" | "member"} r
   * @param {string | null} s
   */
  function writeMe(r, s) {
    const text = storage.getItem(`${PREFIX}extra`);
    const extra = text === null ? {} : JSON.parse(text);
    storage.setItem(`${PREFIX}extra`, JSON.stringify({ ...extra, role: r, myStaffId: s }));
  }
  writeMe(role, staffId);
  const backend = createLocalBackend(storage, PREFIX, now === undefined ? {} : { now });
  return {
    ...backend,
    /**
     * テストから役と名前を変える（setTrialRole とちがい、名前も入れられる）。
     * @param {"manager" | "member"} r
     * @param {string | null} s
     */
    __setMe(r, s) {
      writeMe(r, s);
    },
  };
}
