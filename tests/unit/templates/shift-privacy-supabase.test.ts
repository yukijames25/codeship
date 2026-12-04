import { describe, expect, it } from "vitest";
import { createSupabaseBackend } from "../../../templates/shift-privacy/supabase-backend.js";

type Query = {
  select: (...a: unknown[]) => Query;
  insert: (...a: unknown[]) => Query;
  upsert: (...a: unknown[]) => Query;
  eq: (c: string, v: unknown) => Query;
  then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise<unknown>;
};
type Call = {
  table: string;
  op: string;
  args: unknown[];
  eq: [string, unknown][];
};

/** 呼び出しを記録する偽の supabase client */
function fakeClient(opts: { error?: string; rows?: unknown[]; rpcData?: unknown } = {}) {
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
      return Promise.resolve(
        opts.rpcData === undefined ? result : { data: opts.rpcData, error: null },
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

  it("putShift は列の名前（staff_id / start_time / end_time）にして upsert する", async () => {
    const { client, calls } = fakeClient();
    await createSupabaseBackend(client, WS).putShift({
      id: "s1",
      staffId: "a",
      date: "2026-12-10",
      start: "09:00",
      end: "17:00",
    });
    expect(calls[0].table).toBe("shifts");
    expect(calls[0].op).toBe("upsert");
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
});
