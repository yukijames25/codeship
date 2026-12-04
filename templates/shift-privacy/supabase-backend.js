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
 * @param {any} client supabase-js の client（from と rpc を持つもの）
 * @param {string} workspaceId 職場の id（uuid）
 * @returns {Backend}
 */
export function createSupabaseBackend(client, workspaceId) {
  return {
    async getWorkspace() {
      const data = unwrap(
        await client.from("workspaces").select("salt, iterations, verifier").eq("id", workspaceId),
        "職場の読み込み",
      );
      const row = data && data[0];
      return row ? { salt: row.salt, iterations: row.iterations, verifier: row.verifier } : null;
    },
    async putWorkspace(w) {
      unwrap(
        await client
          .from("workspaces")
          .upsert({ id: workspaceId, salt: w.salt, iterations: w.iterations, verifier: w.verifier }),
        "職場の保存",
      );
    },
    async listStaff() {
      const data = unwrap(
        await client.from("staff").select("id, name_enc").eq("workspace_id", workspaceId),
        "スタッフの読み込み",
      );
      return (data ?? []).map((/** @type {any} */ r) => ({ id: r.id, nameEnc: r.name_enc }));
    },
    async putStaff(rows) {
      unwrap(
        await client
          .from("staff")
          .upsert(rows.map((r) => ({ id: r.id, workspace_id: workspaceId, name_enc: r.nameEnc }))),
        "スタッフの保存",
      );
    },
    async listShifts() {
      const data = unwrap(
        await client
          .from("shifts")
          .select("id, staff_id, date, start_time, end_time")
          .eq("workspace_id", workspaceId),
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
          workspace_id: workspaceId,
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
      unwrap(
        await client.rpc("rotate_workspace", {
          p_workspace: workspaceId,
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
