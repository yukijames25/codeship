import { describe, expect, it } from "vitest";
import { MESSAGES, createSupabaseBackend } from "../../../templates/shift-privacy/supabase-backend.js";

type Query = {
  select: (...a: unknown[]) => Query;
  insert: (...a: unknown[]) => Query;
  upsert: (...a: unknown[]) => Query;
  update: (...a: unknown[]) => Query;
  delete: (...a: unknown[]) => Query;
  eq: (c: string, v: unknown) => Query;
  gte: (c: string, v: unknown) => Query;
  lte: (c: string, v: unknown) => Query;
  order: (c: string, o?: unknown) => Query;
  range: (from: number, to: number) => Query;
  then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise<unknown>;
};
type Call = {
  table: string;
  op: string;
  args: unknown[];
  eq: [string, unknown][];
  gte: [string, unknown][];
  lte: [string, unknown][];
  order: string[];
  range: [number, number][];
  /** insert / update / delete のあとに付けた select の引数 */
  selected: unknown[] | null;
};
type Result = { data: unknown; error: { message: string; code?: string } | null };

/**
 * 呼び出しを記録する偽の supabase client。
 * results を渡すと、from(...) の1回ごとに前から1つずつ返す（足りなくなったら rows / error）。
 */
function fakeClient(
  opts: {
    error?: string;
    code?: string;
    rows?: unknown[];
    rpcData?: unknown;
    rpcError?: { message: string; code?: string };
    results?: Result[];
  } = {},
) {
  const calls: Call[] = [];
  const rpcs: { name: string; args: Record<string, unknown> }[] = [];
  const queue = [...(opts.results ?? [])];
  const base: Result = opts.error
    ? { data: null, error: { message: opts.error, code: opts.code } }
    : { data: opts.rows ?? [], error: null };
  const client = {
    from(table: string) {
      const call: Call = {
        table,
        op: "",
        args: [],
        eq: [],
        gte: [],
        lte: [],
        order: [],
        range: [],
        selected: null,
      };
      calls.push(call);
      const result = queue.length > 0 ? queue.shift()! : base;
      const write = (op: string) => (...a: unknown[]) => {
        call.op = op;
        call.args = a;
        return q;
      };
      const q: Query = {
        select: (...a: unknown[]) => {
          if (call.op === "") {
            call.op = "select";
            call.args = a;
          } else {
            call.selected = a;
          }
          return q;
        },
        insert: write("insert"),
        upsert: write("upsert"),
        update: write("update"),
        delete: write("delete"),
        eq: (c: string, v: unknown) => (call.eq.push([c, v]), q),
        gte: (c: string, v: unknown) => (call.gte.push([c, v]), q),
        lte: (c: string, v: unknown) => (call.lte.push([c, v]), q),
        order: (c: string) => (call.order.push(c), q),
        range: (from: number, to: number) => (call.range.push([from, to]), q),
        then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
          Promise.resolve(result).then(res, rej),
      };
      return q;
    },
    rpc(name: string, args: Record<string, unknown>) {
      rpcs.push({ name, args });
      if (opts.rpcError) {
        return Promise.resolve({ data: null, error: opts.rpcError });
      }
      return Promise.resolve(
        opts.rpcData === undefined ? base : { data: opts.rpcData, error: null },
      );
    },
  };
  return { client, calls, rpcs };
}

const WS = "11111111-1111-1111-1111-111111111111";

describe("shift-privacy supabase backend", () => {
  it("putStaff は staff 表に workspace_id 付きで upsert し、平文の名前を含まない", async () => {
    const { client, calls } = fakeClient();
    const backend = createSupabaseBackend(client, WS);
    await backend.putStaff([{ id: "a", nameEnc: "v1.abc.def", keyVersion: 3 }]);
    expect(calls[0].table).toBe("staff");
    expect(calls[0].op).toBe("upsert");
    expect(calls[0].args[0]).toEqual([
      { id: "a", workspace_id: WS, name_enc: "v1.abc.def", key_version: 3 },
    ]);
    expect(JSON.stringify(calls[0].args)).not.toContain("山田");
  });

  it("listStaff は workspace_id で絞って読む", async () => {
    const { client, calls } = fakeClient({
      rows: [{ id: "a", name_enc: "v1.x.y", key_version: 2 }],
    });
    const rows = await createSupabaseBackend(client, WS).listStaff();
    expect(calls[0].table).toBe("staff");
    expect(calls[0].eq).toContainEqual(["workspace_id", WS]);
    expect(rows).toEqual([{ id: "a", nameEnc: "v1.x.y", keyVersion: 2 }]);
  });

  it("replaceAll は rotate_workspace を1回だけ rpc で呼ぶ", async () => {
    const { client, calls, rpcs } = fakeClient();
    const backend = createSupabaseBackend(client, WS);
    await backend.replaceAll({ salt: "s", iterations: 1000, verifier: "v", keyVersion: 4 }, [
      { id: "a", nameEnc: "v1.n.e", keyVersion: 4 },
    ]);
    expect(rpcs).toHaveLength(1);
    expect(calls).toHaveLength(0);
    expect(rpcs[0].name).toBe("rotate_workspace");
    expect(rpcs[0].args).toEqual({
      p_workspace: WS,
      p_salt: "s",
      p_iterations: 1000,
      p_verifier: "v",
      p_key_version: 3,
      p_staff: [{ id: "a", name_enc: "v1.n.e" }],
    });
  });

  it("getWorkspace は workspaces を id で絞って読み、key_version を keyVersion にする", async () => {
    const { client, calls } = fakeClient({
      rows: [{ salt: "s", iterations: 1000, verifier: "v", key_version: 2 }],
    });
    const w = await createSupabaseBackend(client, WS).getWorkspace();
    expect(calls[0].table).toBe("workspaces");
    expect(calls[0].eq).toContainEqual(["id", WS]);
    expect(w).toEqual({
      salt: "s",
      iterations: 1000,
      verifier: "v",
      keyVersion: 2,
    });
  });

  it("職場が無ければ getWorkspace は null（職場が無いときは id が null でも読める）", async () => {
    expect(await createSupabaseBackend(fakeClient().client, WS).getWorkspace()).toBeNull();
    const { client, calls } = fakeClient();
    expect(await createSupabaseBackend(client, null).getWorkspace()).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("putWorkspace は表に書かず create_workspace を rpc で呼び、できた id を覚える", async () => {
    const { client, calls, rpcs } = fakeClient({ rpcData: "new-id" });
    const backend = createSupabaseBackend(client, null);
    await backend.putWorkspace({
      salt: "s",
      iterations: 1000,
      verifier: "v",
      keyVersion: 1,
    });
    expect(calls).toHaveLength(0);
    expect(rpcs).toEqual([
      {
        name: "create_workspace",
        args: { p_salt: "s", p_iterations: 1000, p_verifier: "v" },
      },
    ]);
    expect(backend.getWorkspaceId()).toBe("new-id");
    await expect(
      backend.putWorkspace({
        salt: "s",
        iterations: 1000,
        verifier: "v",
        keyVersion: 1,
      }),
    ).rejects.toThrow();
  });

  it("putShift は列の名前（staff_id / start_time / end_time）にして insert する（upsert しない）", async () => {
    const { client, calls } = fakeClient();
    await createSupabaseBackend(client, WS).putShift({
      id: "s1",
      staffId: "a",
      date: "2026-12-10",
      start: "09:00",
      end: "17:00",
    });
    expect(calls[0].table).toBe("shifts");
    expect(calls[0].op).toBe("insert");
    expect(calls[0].args[0]).toEqual({
      id: "s1",
      workspace_id: WS,
      staff_id: "a",
      date: "2026-12-10",
      start_time: "09:00",
      end_time: "17:00",
    });
  });

  it("listShifts は workspace_id で絞り、列の名前を元にもどす", async () => {
    const { client, calls } = fakeClient({
      rows: [
        {
          id: "s1",
          staff_id: "a",
          date: "2026-12-10",
          start_time: "09:00",
          end_time: "17:00",
          status: "active",
          edited: false,
        },
      ],
    });
    const rows = await createSupabaseBackend(client, WS).listShifts();
    expect(calls[0].eq).toContainEqual(["workspace_id", WS]);
    expect(rows).toEqual([
      {
        id: "s1",
        staffId: "a",
        date: "2026-12-10",
        start: "09:00",
        end: "17:00",
        status: "active",
        edited: false,
      },
    ]);
  });

  it("client がエラーを返したら message を含む Error を投げる", async () => {
    const { client } = fakeClient({ error: "permission denied" });
    const backend = createSupabaseBackend(client, WS);
    await expect(backend.listStaff()).rejects.toThrow(/permission denied/);
    await expect(backend.putStaff([])).rejects.toThrow(/permission denied/);
    await expect(
      backend.replaceAll({ salt: "s", iterations: 1000, verifier: "v", keyVersion: 2 }, []),
    ).rejects.toThrow(/permission denied/);
  });

  it("listShifts(from, to) は gte / lte で日付を絞り、status と edited を返し、日付・開始の順でたのむ", async () => {
    const { client, calls } = fakeClient({
      rows: [
        {
          id: "s1",
          staff_id: "a",
          date: "2027-01-05",
          start_time: "09:00",
          end_time: "17:00",
          status: "cut",
          edited: true,
        },
      ],
    });
    const rows = await createSupabaseBackend(client, WS).listShifts("2027-01-01", "2027-01-14");
    expect(calls[0].table).toBe("shifts");
    expect(calls[0].args[0]).toContain("status");
    expect(calls[0].args[0]).toContain("edited");
    expect(calls[0].gte).toEqual([["date", "2027-01-01"]]);
    expect(calls[0].lte).toEqual([["date", "2027-01-14"]]);
    expect(calls[0].order.slice(0, 2)).toEqual(["date", "start_time"]);
    expect(rows).toEqual([
      {
        id: "s1",
        staffId: "a",
        date: "2027-01-05",
        start: "09:00",
        end: "17:00",
        status: "cut",
        edited: true,
      },
    ]);
  });

  it("listShifts() は引数なしなら gte / lte を呼ばない", async () => {
    const { client, calls } = fakeClient();
    await createSupabaseBackend(client, WS).listShifts();
    expect(calls[0].gte).toEqual([]);
    expect(calls[0].lte).toEqual([]);
  });

  it("listShifts は 1000 行ずつ読みつぐ（1000・1000・5 で 2005 行）", async () => {
    const page = (n: number, from: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `s${from + i}`,
        staff_id: "a",
        date: "2027-01-05",
        start_time: "09:00",
        end_time: "17:00",
        status: "active",
        edited: false,
      }));
    const { client, calls } = fakeClient({
      results: [
        { data: page(1000, 0), error: null },
        { data: page(1000, 1000), error: null },
        { data: page(5, 2000), error: null },
      ],
    });
    const rows = await createSupabaseBackend(client, WS).listShifts();
    expect(calls.map((c) => c.range)).toEqual([[[0, 999]], [[1000, 1999]], [[2000, 2999]]]);
    expect(rows).toHaveLength(2005);
    expect(rows[2004].id).toBe("s2004");
  });

  it("deleteShift / setShiftStatus / setShiftTime / setPeriodDeadline / deletePeriod は select('id') を付け、0 行なら denied", async () => {
    type B = ReturnType<typeof createSupabaseBackend>;
    const cases: [string, (b: B) => Promise<void>, string, string][] = [
      ["deleteShift", (b) => b.deleteShift("x"), "shifts", "delete"],
      ["setShiftStatus", (b) => b.setShiftStatus("x", "cut"), "shifts", "update"],
      ["setShiftTime", (b) => b.setShiftTime("x", "10:00", "12:00"), "shifts", "update"],
      [
        "setPeriodDeadline",
        (b) => b.setPeriodDeadline("x", "2027-01-01"),
        "shift_periods",
        "update",
      ],
      ["deletePeriod", (b) => b.deletePeriod("x"), "shift_periods", "delete"],
    ];
    for (const [name, run, table, op] of cases) {
      const ok = fakeClient({ rows: [{ id: "x" }] });
      await run(createSupabaseBackend(ok.client, WS));
      expect(ok.calls[0].table, name).toBe(table);
      expect(ok.calls[0].op, name).toBe(op);
      expect(ok.calls[0].eq, name).toContainEqual(["id", "x"]);
      expect(ok.calls[0].eq, name).toContainEqual(["workspace_id", WS]);
      expect(ok.calls[0].selected, name).toEqual(["id"]);

      const none = fakeClient({ rows: [] });
      await expect(run(createSupabaseBackend(none.client, WS)), name).rejects.toThrow(
        MESSAGES.denied,
      );
    }
  });

  it("setShiftStatus / setShiftTime / setPeriodDeadline は列の名前で update する", async () => {
    const a = fakeClient({ rows: [{ id: "x" }] });
    const b = createSupabaseBackend(a.client, WS);
    await b.setShiftStatus("x", "cut");
    await b.setShiftTime("x", "10:00", "24:00");
    await b.setPeriodDeadline("x", "2026-12-25");
    expect(a.calls.map((c) => c.args[0])).toEqual([
      { status: "cut" },
      { start_time: "10:00", end_time: "24:00" },
      { deadline: "2026-12-25" },
    ]);
  });

  it("deleteDateRequired は 0 行でも投げない", async () => {
    const { client, calls } = fakeClient({ rows: [] });
    await createSupabaseBackend(client, WS).deleteDateRequired("2027-01-05");
    expect(calls[0].table).toBe("required_dates");
    expect(calls[0].op).toBe("delete");
    expect(calls[0].eq).toContainEqual(["workspace_id", WS]);
    expect(calls[0].eq).toContainEqual(["date", "2027-01-05"]);
  });

  it("エラーの code を日本語の文に言いかえる", async () => {
    const table: [string, string][] = [
      ["42501", MESSAGES.denied],
      ["23505", MESSAGES.duplicate],
      ["23P01", MESSAGES.overlap],
      ["23514", MESSAGES.shape],
    ];
    for (const [code, text] of table) {
      const { client } = fakeClient({ error: "new row violates something", code });
      const err = await createSupabaseBackend(client, WS)
        .putShift({ id: "s1", staffId: "a", date: "2027-01-05", start: "09:00", end: "17:00" })
        .catch((e: unknown) => e);
      expect(err, code).toBeInstanceOf(Error);
      expect((err as Error).message, code).toBe(text);
    }
  });

  it("rpc の PGRST202 は old、P0001 の日本語の文はそのまま", async () => {
    const old = fakeClient({
      rpcError: { message: "Could not find the function", code: "PGRST202" },
    });
    await expect(createSupabaseBackend(old.client, WS).claimStaff("s")).rejects.toThrow(
      MESSAGES.old,
    );
    const taken = fakeClient({
      rpcError: { message: "その名前は、ほかの人がえらんでいます", code: "P0001" },
    });
    const err = await createSupabaseBackend(taken.client, WS)
      .claimStaff("s")
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe("その名前は、ほかの人がえらんでいます");
  });

  it("MESSAGES の文", () => {
    expect(MESSAGES).toEqual({
      old: "データベースの準備が古いです。Yuki に知らせてください",
      denied: "しめきりを過ぎているか、受付の期間の外か、自分のシフトではありません",
      duplicate: "同じシフトが、もう入っています",
      overlap: "ほかの期間と重なっています",
      shape: "入れた値の形がちがいます",
    });
  });

  it("getMe は職場の id が null なら rpc を呼ばずに店長を返す", async () => {
    const { client, rpcs } = fakeClient();
    expect(await createSupabaseBackend(client, null).getMe()).toEqual({
      role: "manager",
      staffId: null,
      trial: false,
    });
    expect(rpcs).toHaveLength(0);
  });

  it("getMe は get_me を呼び、版2なら役と名前を返す", async () => {
    const { client, rpcs } = fakeClient({
      rpcData: { role: "member", staff_id: "s", schema_version: 2 },
    });
    expect(await createSupabaseBackend(client, WS).getMe()).toEqual({
      role: "member",
      staffId: "s",
      trial: false,
    });
    expect(rpcs).toEqual([{ name: "get_me", args: { p_workspace: WS } }]);
  });

  it("getMe は schema_version が 1 なら old、get_me が無ければ old", async () => {
    const v1 = fakeClient({ rpcData: { role: "manager", staff_id: null, schema_version: 1 } });
    await expect(createSupabaseBackend(v1.client, WS).getMe()).rejects.toThrow(MESSAGES.old);
    const none = fakeClient({ rpcError: { message: "not found", code: "PGRST202" } });
    await expect(createSupabaseBackend(none.client, WS).getMe()).rejects.toThrow(MESSAGES.old);
  });

  it("setTrialRole は「お試しモードだけで使えます」を投げる", async () => {
    await expect(
      createSupabaseBackend(fakeClient().client, WS).setTrialRole("member"),
    ).rejects.toThrow("お試しモードだけで使えます");
  });

  it("listClaims / claimStaff / releaseStaff は rpc を呼ぶ", async () => {
    const a = fakeClient({ rpcData: [{ staff_id: "s1", mine: true }] });
    const b = createSupabaseBackend(a.client, WS);
    expect(await b.listClaims()).toEqual([{ staffId: "s1", mine: true }]);
    await b.claimStaff("s2");
    await b.releaseStaff("s3");
    expect(a.rpcs).toEqual([
      { name: "list_claims", args: { p_workspace: WS } },
      { name: "claim_staff", args: { p_staff: "s2" } },
      { name: "release_staff", args: { p_staff: "s3" } },
    ]);
  });

  it("listPeriods / putPeriod は shift_periods の列の名前にする", async () => {
    const a = fakeClient({
      rows: [
        { id: "p1", start_date: "2027-01-01", end_date: "2027-01-14", deadline: "2026-12-25" },
      ],
    });
    const b = createSupabaseBackend(a.client, WS);
    expect(await b.listPeriods()).toEqual([
      { id: "p1", start: "2027-01-01", end: "2027-01-14", deadline: "2026-12-25" },
    ]);
    expect(a.calls[0].table).toBe("shift_periods");
    expect(a.calls[0].eq).toContainEqual(["workspace_id", WS]);
    await b.putPeriod({ start: "2027-01-15", end: "2027-01-31", deadline: "2027-01-10" });
    expect(a.calls[1].table).toBe("shift_periods");
    expect(a.calls[1].op).toBe("insert");
    expect(a.calls[1].args[0]).toEqual({
      workspace_id: WS,
      start_date: "2027-01-15",
      end_date: "2027-01-31",
      deadline: "2027-01-10",
    });
  });

  it("getRequired は行の無い曜日を1にし、日は範囲の中だけたのむ", async () => {
    const { client, calls } = fakeClient({
      results: [
        { data: [{ weekday: 1, required: 2 }], error: null },
        { data: [{ date: "2027-01-05", required: 3 }], error: null },
      ],
    });
    const r = await createSupabaseBackend(client, WS).getRequired("2027-01-01", "2027-01-14");
    expect(r).toEqual({
      weekdays: [1, 2, 1, 1, 1, 1, 1],
      dates: [{ date: "2027-01-05", required: 3 }],
    });
    expect(calls[0].table).toBe("required_weekdays");
    expect(calls[0].eq).toContainEqual(["workspace_id", WS]);
    expect(calls[1].table).toBe("required_dates");
    expect(calls[1].eq).toContainEqual(["workspace_id", WS]);
    expect(calls[1].gte).toEqual([["date", "2027-01-01"]]);
    expect(calls[1].lte).toEqual([["date", "2027-01-14"]]);
  });

  it("putWeekdayRequired / putDateRequired は主キーで upsert する", async () => {
    const a = fakeClient();
    const b = createSupabaseBackend(a.client, WS);
    await b.putWeekdayRequired(3, 4);
    await b.putDateRequired("2027-01-05", 0);
    expect(a.calls[0].table).toBe("required_weekdays");
    expect(a.calls[0].op).toBe("upsert");
    expect(a.calls[0].args).toEqual([
      { workspace_id: WS, weekday: 3, required: 4 },
      { onConflict: "workspace_id,weekday" },
    ]);
    expect(a.calls[1].table).toBe("required_dates");
    expect(a.calls[1].op).toBe("upsert");
    expect(a.calls[1].args).toEqual([
      { workspace_id: WS, date: "2027-01-05", required: 0 },
      { onConflict: "workspace_id,date" },
    ]);
  });
});
