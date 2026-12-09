// @ts-check
// Supabase に保存するバックエンド。supabase-js はこのファイルでは import しない。
// client（createClient で作ったもの）は、使う側が外から渡す。
// サーバーに送るのは salt・回数・verifier・暗号文・シフトの日時・状態・数だけ。合言葉と鍵は送らない。
// 決まり（だれが何をできるか）はサーバーの RLS と関数が守る。ここは送って、断られたら日本語にするだけ。

/** @typedef {import("./store.js").Backend} Backend */

/**
 * @typedef {{ id: string, staffId: string, date: string, start: string, end: string, status: string, edited: boolean }} ShiftFull
 * @typedef {{ id: string, start: string, end: string, deadline: string }} Period
 * @typedef {{ weekdays: number[], dates: { date: string, required: number }[] }} Required
 * @typedef {{ role: "manager" | "member", staffId: string | null, trial: boolean }} Me
 */

/**
 * Supabase のバックエンドが、Backend に足して持つもの（設計書 §5「バックエンドの約束」）。
 * @typedef {object} SupabaseExtra
 * @property {() => string | null} getWorkspaceId
 * @property {(from?: string, to?: string) => Promise<ShiftFull[]>} listShifts 日付の範囲（両端をふくむ）。日付・開始の順。引数なしは全部
 * @property {() => Promise<Me>} getMe
 * @property {(role: string) => Promise<void>} setTrialRole お試しだけ。ここではいつも断る
 * @property {() => Promise<{ staffId: string, mine: boolean }[]>} listClaims
 * @property {(staffId: string) => Promise<void>} claimStaff
 * @property {(staffId: string) => Promise<void>} releaseStaff
 * @property {(id: string) => Promise<void>} deleteShift
 * @property {(id: string, status: string) => Promise<void>} setShiftStatus
 * @property {(id: string, start: string, end: string) => Promise<void>} setShiftTime
 * @property {() => Promise<Period[]>} listPeriods
 * @property {(p: { id?: string, start: string, end: string, deadline: string }) => Promise<void>} putPeriod
 * @property {(id: string, deadline: string) => Promise<void>} setPeriodDeadline
 * @property {(id: string) => Promise<void>} deletePeriod
 * @property {(from: string, to: string) => Promise<Required>} getRequired
 * @property {(weekday: number, required: number) => Promise<void>} putWeekdayRequired
 * @property {(date: string, required: number) => Promise<void>} putDateRequired
 * @property {(date: string) => Promise<void>} deleteDateRequired
 */

/** 画面に出す文。サーバーのエラーの code を、この文に言いかえる。 */
export const MESSAGES = {
  old: "データベースの準備が古いです。Yuki に知らせてください",
  denied: "しめきりを過ぎているか、受付の期間の外か、自分のシフトではありません",
  duplicate: "同じシフトが、もう入っています",
  overlap: "ほかの期間と重なっています",
  shape: "入れた値の形がちがいます",
};

/** エラーの code → 文。ここに無い code は、元の message を出す。 */
const CODE_MESSAGES = {
  PGRST202: MESSAGES.old, // 関数が無い（古いデータベース）
  42501: MESSAGES.denied, // 権限が無い（RLS が断った）
  23505: MESSAGES.duplicate, // 一意の決まり（同じシフト）
  "23P01": MESSAGES.overlap, // 除外の決まり（期間の重なり）
  23514: MESSAGES.shape, // 検査の決まり（時間の形・期間の長さ・人数）
};

/** 1回で読む行の数（Supabase の既定の上限と同じ）。 */
const PAGE_SIZE = 1000;

/**
 * Supabase の結果を調べて、エラーなら Error を投げる。なければ data を返す。
 * code が表にあれば、その文。関数が投げた例外（P0001）は日本語の文なので、そのまま出す。
 * @param {{ data: any, error: { message: string, code?: string } | null }} result
 * @param {string} what 何をしていたか（エラー文に入れる）
 * @returns {any}
 */
function unwrap(result, what) {
  const error = result.error;
  if (error) {
    const code = error.code ?? "";
    if (Object.prototype.hasOwnProperty.call(CODE_MESSAGES, code)) {
      throw new Error(CODE_MESSAGES[/** @type {keyof typeof CODE_MESSAGES} */ (code)]);
    }
    if (code === "P0001") {
      throw new Error(error.message);
    }
    throw new Error(`${what}に失敗しました: ${error.message}`);
  }
  return result.data;
}

/**
 * 変えた行（`.select("id")` で受け取ったもの）が 0 行なら、断られたものとして投げる。
 * RLS は、断ってもエラーを返さずに 0 行にすることがあるため。
 * @param {{ data: any, error: { message: string, code?: string } | null }} result
 * @param {string} what
 */
function unwrapChanged(result, what) {
  const data = unwrap(result, what);
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error(MESSAGES.denied);
  }
}

/**
 * Supabase に保存するバックエンドをつくる。
 * 職場がまだ無いときは workspaceId に null を渡す。putWorkspace（setupWorkspace の中で呼ばれる）が
 * サーバーの create_workspace で職場をつくり、できた id を getWorkspaceId() で取り出せる。
 * @param {any} client supabase-js の client（from と rpc を持つもの）
 * @param {string | null} workspaceId 職場の id（uuid）。まだ無ければ null
 * @returns {Backend & SupabaseExtra}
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
    /**
     * @param {string} [from] はじめの日（ふくむ）
     * @param {string} [to] おわりの日（ふくむ）
     */
    async listShifts(from, to) {
      // Supabase は1回に 1000 行までしか返さないので、range で読みつぐ。
      /** @type {any[]} */
      const all = [];
      let offset = 0;
      for (;;) {
        let query = client
          .from("shifts")
          .select("id, staff_id, date, start_time, end_time, status, edited")
          .eq("workspace_id", currentId);
        if (from !== undefined) {
          query = query.gte("date", from);
        }
        if (to !== undefined) {
          query = query.lte("date", to);
        }
        const page =
          unwrap(
            await query
              .order("date")
              .order("start_time")
              .order("id")
              .range(offset, offset + PAGE_SIZE - 1),
            "シフトの読み込み",
          ) ?? [];
        all.push(...page);
        if (page.length < PAGE_SIZE) {
          break;
        }
        offset += PAGE_SIZE;
      }
      return all.map((r) => ({
        id: r.id,
        staffId: r.staff_id,
        date: r.date,
        start: r.start_time,
        end: r.end_time,
        status: r.status ?? "active",
        edited: r.edited === true,
      }));
    },
    async putShift(row) {
      // 足すだけ（スタッフには update の権限が無いので upsert にしない）。
      unwrap(
        await client.from("shifts").insert({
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
    async getMe() {
      // 職場がまだ無い（店長の最初のログイン）ときは、聞かずに店長とする。
      if (!currentId) {
        return { role: "manager", staffId: null, trial: false };
      }
      const data = unwrap(
        await client.rpc("get_me", { p_workspace: currentId }),
        "自分の役の読み込み",
      );
      if (!data || typeof data.schema_version !== "number" || data.schema_version < 2) {
        throw new Error(MESSAGES.old);
      }
      return {
        role: data.role === "member" ? "member" : "manager",
        staffId: data.staff_id ?? null,
        trial: false,
      };
    },
    async setTrialRole() {
      throw new Error("お試しモードだけで使えます");
    },
    async listClaims() {
      const data = unwrap(
        await client.rpc("list_claims", { p_workspace: currentId }),
        "えらばれた名前の読み込み",
      );
      return (data ?? []).map((/** @type {any} */ r) => ({
        staffId: r.staff_id,
        mine: r.mine === true,
      }));
    },
    async claimStaff(staffId) {
      unwrap(await client.rpc("claim_staff", { p_staff: staffId }), "名前をえらぶの");
    },
    async releaseStaff(staffId) {
      unwrap(await client.rpc("release_staff", { p_staff: staffId }), "ひもづけを外すの");
    },
    async deleteShift(id) {
      unwrapChanged(
        await client
          .from("shifts")
          .delete()
          .eq("id", id)
          .eq("workspace_id", currentId)
          .select("id"),
        "シフトの取り消し",
      );
    },
    async setShiftStatus(id, status) {
      unwrapChanged(
        await client
          .from("shifts")
          .update({ status })
          .eq("id", id)
          .eq("workspace_id", currentId)
          .select("id"),
        "シフトの状態の変更",
      );
    },
    async setShiftTime(id, start, end) {
      // edited はサーバーのトリガーが立てる。
      unwrapChanged(
        await client
          .from("shifts")
          .update({ start_time: start, end_time: end })
          .eq("id", id)
          .eq("workspace_id", currentId)
          .select("id"),
        "シフトの時間の変更",
      );
    },
    async listPeriods() {
      const data = unwrap(
        await client
          .from("shift_periods")
          .select("id, start_date, end_date, deadline")
          .eq("workspace_id", currentId)
          .order("start_date"),
        "期間の読み込み",
      );
      return (data ?? []).map((/** @type {any} */ r) => ({
        id: r.id,
        start: r.start_date,
        end: r.end_date,
        deadline: r.deadline,
      }));
    },
    async putPeriod(p) {
      /** @type {Record<string, string | null>} */
      const row = {
        workspace_id: currentId,
        start_date: p.start,
        end_date: p.end,
        deadline: p.deadline,
      };
      if (p.id) {
        row.id = p.id;
      }
      unwrap(await client.from("shift_periods").insert(row), "期間の保存");
    },
    async setPeriodDeadline(id, deadline) {
      unwrapChanged(
        await client
          .from("shift_periods")
          .update({ deadline })
          .eq("id", id)
          .eq("workspace_id", currentId)
          .select("id"),
        "しめきりの変更",
      );
    },
    async deletePeriod(id) {
      unwrapChanged(
        await client
          .from("shift_periods")
          .delete()
          .eq("id", id)
          .eq("workspace_id", currentId)
          .select("id"),
        "期間の削除",
      );
    },
    async getRequired(from, to) {
      const weekdayRows = unwrap(
        await client
          .from("required_weekdays")
          .select("weekday, required")
          .eq("workspace_id", currentId),
        "必要な人数の読み込み",
      );
      // 行が無い曜日は1人。
      const weekdays = [1, 1, 1, 1, 1, 1, 1];
      for (const r of weekdayRows ?? []) {
        if (r.weekday >= 0 && r.weekday <= 6) {
          weekdays[r.weekday] = r.required;
        }
      }
      const dateRows = unwrap(
        await client
          .from("required_dates")
          .select("date, required")
          .eq("workspace_id", currentId)
          .gte("date", from)
          .lte("date", to)
          .order("date"),
        "必要な人数の読み込み",
      );
      return {
        weekdays,
        dates: (dateRows ?? []).map((/** @type {any} */ r) => ({
          date: r.date,
          required: r.required,
        })),
      };
    },
    async putWeekdayRequired(weekday, required) {
      unwrap(
        await client
          .from("required_weekdays")
          .upsert(
            { workspace_id: currentId, weekday, required },
            { onConflict: "workspace_id,weekday" },
          ),
        "必要な人数の保存",
      );
    },
    async putDateRequired(date, required) {
      unwrap(
        await client
          .from("required_dates")
          .upsert(
            { workspace_id: currentId, date, required },
            { onConflict: "workspace_id,date" },
          ),
        "必要な人数の保存",
      );
    },
    async deleteDateRequired(date) {
      // 「戻す」は何度押してもよいので、0 行でも投げない。
      unwrap(
        await client
          .from("required_dates")
          .delete()
          .eq("workspace_id", currentId)
          .eq("date", date),
        "必要な人数を戻すの",
      );
    },
  };
}
