// @ts-check
// Supabase に保存するバックエンド。supabase-js はこのファイルでは import しない。
// client（createClient で作ったもの）は、使う側が外から渡す。
// サーバーに送るのは salt・回数・verifier・暗号文・シフトの日時だけ。合言葉と鍵は送らない。

/** @typedef {import("./store.js").Backend} Backend */

/**
 * Supabase の結果を調べて、エラーなら Error を投げる。なければ data を返す。
 * @param {{ data: any, error: { message: string } | null }} result
 * @param {string} what 何をしていたか（エラー文に入れる）
 * @returns {any}
 */
function unwrap(result, what) {
  if (result.error) {
    throw new Error(`${what}に失敗しました: ${result.error.message}`);
  }
  return result.data;
}

/**
 * Supabase に保存するバックエンドをつくる。
 * 職場がまだ無いときは workspaceId に null を渡す。putWorkspace（setupWorkspace の中で呼ばれる）が
 * サーバーの create_workspace で職場をつくり、できた id を getWorkspaceId() で取り出せる。
 * @param {any} client supabase-js の client（from と rpc を持つもの）
 * @param {string | null} workspaceId 職場の id（uuid）。まだ無ければ null
 * @returns {Backend & { getWorkspaceId: () => string | null }}
 */
export function createSupabaseBackend(client, workspaceId) {
  let currentId = workspaceId;
  return {
    getWorkspaceId() {
      return currentId;
    },
    async getWorkspace() {
      if (!currentId) {
        return null;
      }
      const data = unwrap(
        await client
          .from("workspaces")
          .select("salt, iterations, verifier, key_version")
          .eq("id", currentId),
        "職場の読み込み",
      );
      const row = data && data[0];
      return row
        ? {
            salt: row.salt,
            iterations: row.iterations,
            verifier: row.verifier,
            keyVersion: row.key_version,
          }
        : null;
    },
    async putWorkspace(w) {
      // 職場をつくるだけ（作った人が manager になる）。すでにあるときは Error。
      if (currentId) {
        throw new Error("職場はすでにあります");
      }
      currentId = unwrap(
        await client.rpc("create_workspace", {
          p_salt: w.salt,
          p_iterations: w.iterations,
          p_verifier: w.verifier,
        }),
        "職場の作成",
      );
    },
    async listStaff() {
      const data = unwrap(
        await client
          .from("staff")
          .select("id, name_enc, key_version")
          .eq("workspace_id", currentId),
        "スタッフの読み込み",
      );
      return (data ?? []).map((/** @type {any} */ r) => ({
        id: r.id,
        nameEnc: r.name_enc,
        keyVersion: r.key_version,
      }));
    },
    async putStaff(rows) {
      unwrap(
        await client.from("staff").upsert(
          rows.map((r) => ({
            id: r.id,
            workspace_id: currentId,
            name_enc: r.nameEnc,
            key_version: r.keyVersion,
          })),
        ),
        "スタッフの保存",
      );
    },
    async listShifts() {
      const data = unwrap(
        await client
          .from("shifts")
          .select("id, staff_id, date, start_time, end_time")
          .eq("workspace_id", currentId),
        "シフトの読み込み",
      );
      return (data ?? []).map((/** @type {any} */ r) => ({
        id: r.id,
        staffId: r.staff_id,
        date: r.date,
        start: r.start_time,
        end: r.end_time,
      }));
    },
    async putShift(row) {
      unwrap(
        await client.from("shifts").upsert({
          id: row.id,
          workspace_id: currentId,
          staff_id: row.staffId,
          date: row.date,
          start_time: row.start,
          end_time: row.end,
        }),
        "シフトの保存",
      );
    },
    async replaceAll(w, rows) {
      // 合言葉の変更。サーバー側の関数が1つのトランザクションで、全部を一度に置きかえる。
      // w.keyVersion は「あたらしい」番号。サーバーには、読んだときの番号（1 つ前）を渡す。
      // スタッフの顔ぶれや番号がずれていると、サーバーが何も変えずに断る。
      unwrap(
        await client.rpc("rotate_workspace", {
          p_workspace: currentId,
          p_key_version: w.keyVersion - 1,
          p_salt: w.salt,
          p_iterations: w.iterations,
          p_verifier: w.verifier,
          p_staff: rows.map((r) => ({ id: r.id, name_enc: r.nameEnc })),
        }),
        "合言葉の変更",
      );
    },
  };
}
