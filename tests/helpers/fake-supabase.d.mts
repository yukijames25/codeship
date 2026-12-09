// tests/helpers/fake-supabase.mjs の型（Node のテストから型つきで import するため）。

export type FakeError = { message: string; code: string; details: string | null; hint: string | null };

export type FakeResult<T = unknown> = {
  data: T;
  error: FakeError | null;
  count: number | null;
  status: number;
  statusText: string;
};

export interface FakeQuery extends PromiseLike<FakeResult<unknown>> {
  select(cols?: string): FakeQuery;
  insert(rows: Record<string, unknown> | Record<string, unknown>[]): FakeQuery;
  upsert(
    rows: Record<string, unknown> | Record<string, unknown>[],
    options?: { onConflict?: string; ignoreDuplicates?: boolean },
  ): FakeQuery;
  update(values: Record<string, unknown>): FakeQuery;
  delete(): FakeQuery;
  eq(column: string, value: unknown): FakeQuery;
  neq(column: string, value: unknown): FakeQuery;
  is(column: string, value: unknown): FakeQuery;
  in(column: string, values: unknown[]): FakeQuery;
  gt(column: string, value: unknown): FakeQuery;
  gte(column: string, value: unknown): FakeQuery;
  lt(column: string, value: unknown): FakeQuery;
  lte(column: string, value: unknown): FakeQuery;
  order(column: string, options?: { ascending?: boolean }): FakeQuery;
  limit(n: number): FakeQuery;
  range(from: number, to: number): FakeQuery;
  single(): FakeQuery;
  maybeSingle(): FakeQuery;
}

export type FakeSession = { access_token: string; user: { id: string; email: string } };

export interface FakeClient {
  supabaseUrl: string;
  supabaseKey: string;
  auth: {
    signInWithPassword(c: { email: string; password: string }): Promise<{
      data: { user: FakeSession["user"] | null; session: FakeSession | null };
      error: Error | null;
    }>;
    signOut(): Promise<{ error: null }>;
    getSession(): Promise<{ data: { session: FakeSession | null }; error: null }>;
    getUser(): Promise<{ data: { user: FakeSession["user"] | null }; error: Error | null }>;
    onAuthStateChange(cb: (event: string, session: FakeSession | null) => void): {
      data: { subscription: { id: string; unsubscribe: () => void } };
    };
  };
  from(table: string): FakeQuery;
  rpc(name: string, args?: Record<string, unknown>): Promise<FakeResult<unknown>>;
}

export type FakeShiftRow = {
  id: string;
  workspace_id: string;
  staff_id: string;
  date: string;
  start_time: string;
  end_time: string;
  status: "active" | "cut";
  edited: boolean;
};

export type FakeDb = {
  users: { id: string; email: string; password: string }[];
  clock: number;
  /** サーバーの時計（ISO）。null なら本当の時計 */
  now: string | null;
  workspaces: { id: string; salt: string; iterations: number; key_version: number; verifier: string; created_at: string }[];
  workspace_members: { workspace_id: string; user_id: string; role: "manager" | "member" }[];
  staff: { id: string; workspace_id: string; name_enc: string; key_version: number }[];
  shifts: FakeShiftRow[];
  staff_links: { staff_id: string; workspace_id: string; user_id: string }[];
  claim_blocks: { staff_id: string; workspace_id: string; user_id: string }[];
  shift_periods: { id: string; workspace_id: string; start_date: string; end_date: string; deadline: string }[];
  required_weekdays: { workspace_id: string; weekday: number; required: number }[];
  required_dates: { workspace_id: string; date: string; required: number }[];
};

export declare const fakeControl: {
  /** メンターがダッシュボードの SQL で、メンバーを足すのと同じ */
  addMember(email: string, workspaceId: string, role?: "manager" | "member"): void;
  /** DB とログインを消す */
  reset(): void;
  dump(): FakeDb;
  /** サーバーの時計を決める（ISO の時刻）。null で本当の時計に戻す */
  setNow(iso: string | null): void;
  /** パスワードなしで、その人としてログインする */
  signInAs(email: string): void;
};

export declare function createClient(url: string, key: string, options?: unknown): FakeClient;

declare const _default: { createClient: typeof createClient };
export default _default;
