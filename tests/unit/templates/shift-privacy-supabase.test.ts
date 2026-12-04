import { describe, expect, it } from "vitest";
import { createSupabaseBackend } from "../../../templates/shift-privacy/supabase-backend.js";

type Query = {
  select: (...a: unknown[]) => Query;
  insert: (...a: unknown[]) => Query;
  upsert: (...a: unknown[]) => Query;
  eq: (c: string, v: unknown) => Query;
  then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise<unknown>;
};
type Call = { table: string; op: string; args: unknown[]; eq: [string, unknown][] };

/** 呼び出しを記録する偽の supabase client */
function fakeClient(opts: { error?: string; rows?: unknown[] } = {}) {
  const calls: Call[] = [];
  const rpcs: { name: string; args: Record<string, unknown> }[] = [];
  const result = opts.error
    ? { data: null, error: { message: opts.error } }
    : { data: opts.rows ?? [], error: null };
  const client = {
    from(table: string) {
      const call: Call = { table, op: "", args: [], eq: [] };
      calls.push(call);
      const q: Query = {
        select: (...a: unknown[]) => ((call.op = "select"), (call.args = a), q),
        insert: (...a: unknown[]) => ((call.op = "insert"), (call.args = a), q),
        upsert: (...a: unknown[]) => ((call.op = "upsert"), (call.args = a), q),
        eq: (c: string, v: unknown) => (call.eq.push([c, v]), q),
        then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
          Promise.resolve(result).then(res, rej),
      };
      return q;
    },
    rpc(name: string, args: Record<string, unknown>) {
      rpcs.push({ name, args });
      return Promise.resolve(result);
    },
  };
  return { client, calls, rpcs };
}

const WS = "11111111-1111-1111-1111-111111111111";

describe("shift-privacy supabase backend", () => {
  it("putStaff は staff 表に workspace_id 付きで upsert し、平文の名前を含まない", async () => {
    const { client, calls } = fakeClient();
    const backend = createSupabaseBackend(client, WS);
    await backend.putStaff([{ id: "a", nameEnc: "v1.abc.def" }]);
    expect(calls[0].table).toBe("staff");
    expect(calls[0].op).toBe("upsert");
    expect(calls[0].args[0]).toEqual([{ id: "a", workspace_id: WS, name_enc: "v1.abc.def" }]);
    expect(JSON.stringify(calls[0].args)).not.toContain("山田");
  });

  it("listStaff は workspace_id で絞って読む", async () => {
    const { client, calls } = fakeClient({ rows: [{ id: "a", name_enc: "v1.x.y" }] });
    const rows = await createSupabaseBackend(client, WS).listStaff();
    expect(calls[0].table).toBe("staff");
    expect(calls[0].eq).toContainEqual(["workspace_id", WS]);
    expect(rows).toEqual([{ id: "a", nameEnc: "v1.x.y" }]);
  });

  it("replaceAll は rotate_workspace を1回だけ rpc で呼ぶ", async () => {
    const { client, calls, rpcs } = fakeClient();
    const backend = createSupabaseBackend(client, WS);
    await backend.replaceAll({ salt: "s", iterations: 1000, verifier: "v" }, [{ id: "a", nameEnc: "v1.n.e" }]);
    expect(rpcs).toHaveLength(1);
    expect(calls).toHaveLength(0);
    expect(rpcs[0].name).toBe("rotate_workspace");
    expect(rpcs[0].args).toEqual({
      p_workspace: WS,
      p_salt: "s",
      p_iterations: 1000,
      p_verifier: "v",
      p_staff: [{ id: "a", name_enc: "v1.n.e" }],
    });
  });

  it("client がエラーを返したら message を含む Error を投げる", async () => {
    const { client } = fakeClient({ error: "permission denied" });
    const backend = createSupabaseBackend(client, WS);
    await expect(backend.listStaff()).rejects.toThrow(/permission denied/);
    await expect(backend.putStaff([])).rejects.toThrow(/permission denied/);
    await expect(
      backend.replaceAll({ salt: "s", iterations: 1, verifier: "v" }, []),
    ).rejects.toThrow(/permission denied/);
  });
});
