import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const SHIM_URL = new URL("./auth-shim.sql", import.meta.url);
const MIGRATION_URL = new URL(
  "../../supabase/migrations/20261203000000_r1_core.sql",
  import.meta.url,
);

const R3_MIGRATION_URL = new URL(
  "../../supabase/migrations/20261209000000_r3_development.sql",
  import.meta.url,
);

const R4_MIGRATION_URL = new URL(
  "../../supabase/migrations/20261210000000_r4_implementation.sql",
  import.meta.url,
);

const R4B_MIGRATION_URL = new URL(
  "../../supabase/migrations/20261211000000_r4b_hide_rejected_hints.sql",
  import.meta.url,
);

const MENTOR_MFA_MIGRATION_URL = new URL(
  "../../supabase/migrations/20261213000000_mentor_mfa.sql",
  import.meta.url,
);

const ERROR_LOGS_MIGRATION_URL = new URL(
  "../../supabase/migrations/20261212010000_error_logs.sql",
  import.meta.url,
);

/** JWT の aal クレーム（aal1 = パスワードだけ、aal2 = 二段階認証まで済んだ） */
export type Aal = "aal1" | "aal2";

export type AsUserOptions = {
  /** 既定は "aal1" */
  aal?: Aal;
};

export type TestDb = {
  db: PGlite;
  /** 認証済みユーザー（role authenticated, auth.uid() = id、auth.jwt() に sub と aal）として振る舞う */
  asUser(id: string, options?: AsUserOptions): Promise<void>;
  /** service_role（RLS をバイパス）として振る舞う */
  asService(): Promise<void>;
  /** 未ログイン（role anon）として振る舞う */
  asAnon(): Promise<void>;
  /** 管理者（スーパーユーザー）に戻る。auth.users への登録などに使う */
  reset(): Promise<void>;
  /** R4 と R4b の migration を流す（withoutR4 で作ったときだけ使う。本番と同じく R3 のデータの上に流す） */
  applyR4(): Promise<void>;
  /** R4b の migration（弾いた応答を学習者から隠す）だけをもう一度流す（何回流してもよいかを確かめる） */
  applyR4b(): Promise<void>;
  /** エラーの記録（error_logs）の migration をもう一度流す（何回流してもよいかを確かめる） */
  applyErrorLogs(): Promise<void>;
  /** メンターの二段階認証（is_mentor() に aal2 を足す）の migration を流す。既定では流さない（明示して流す） */
  applyMentorMfa(): Promise<void>;
};

export type CreateTestDbOptions = {
  /** true なら R3 までで止める（R4 の埋め戻しを確かめるため。R4b も流さない） */
  withoutR4?: boolean;
  /** true なら error_logs の migration を流さない（流す前の状態を確かめるため） */
  withoutErrorLogs?: boolean;
};

async function switchRole(db: PGlite, role: string, sub: string, aal: Aal = "aal1") {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]);
  const claims = sub ? JSON.stringify({ sub, aal }) : "";
  await db.query("select set_config('request.jwt.claims', $1, false)", [claims]);
  if (role) await db.exec(`set role ${role}`);
}

export async function createTestDb(options: CreateTestDbOptions = {}): Promise<TestDb> {
  const db = await PGlite.create();
  await db.exec(await readFile(SHIM_URL, "utf8"));
  await db.exec(await readFile(MIGRATION_URL, "utf8"));
  await db.exec(await readFile(R3_MIGRATION_URL, "utf8"));
  const applyR4b = async () => {
    await switchRole(db, "", "");
    await db.exec(await readFile(R4B_MIGRATION_URL, "utf8"));
  };
  const applyR4 = async () => {
    await switchRole(db, "", "");
    await db.exec(await readFile(R4_MIGRATION_URL, "utf8"));
    await applyR4b();
  };
  const applyErrorLogs = async () => {
    await switchRole(db, "", "");
    await db.exec(await readFile(ERROR_LOGS_MIGRATION_URL, "utf8"));
  };
  const applyMentorMfa = async () => {
    await switchRole(db, "", "");
    await db.exec(await readFile(MENTOR_MFA_MIGRATION_URL, "utf8"));
  };
  if (!options.withoutR4) await applyR4();
  if (!options.withoutR4 && !options.withoutErrorLogs) await applyErrorLogs();
  return {
    db,
    asUser: (id, opts) => switchRole(db, "authenticated", id, opts?.aal ?? "aal1"),
    asService: () => switchRole(db, "service_role", ""),
    asAnon: () => switchRole(db, "anon", ""),
    reset: () => switchRole(db, "", ""),
    applyR4,
    applyR4b,
    applyErrorLogs,
    applyMentorMfa,
  };
}
