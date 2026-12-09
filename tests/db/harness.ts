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

export type TestDb = {
  db: PGlite;
  /** 認証済みユーザー（role authenticated, auth.uid() = id）として振る舞う */
  asUser(id: string): Promise<void>;
  /** service_role（RLS をバイパス）として振る舞う */
  asService(): Promise<void>;
  /** 未ログイン（role anon）として振る舞う */
  asAnon(): Promise<void>;
  /** 管理者（スーパーユーザー）に戻る。auth.users への登録などに使う */
  reset(): Promise<void>;
};

async function switchRole(db: PGlite, role: string, sub: string) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]);
  if (role) await db.exec(`set role ${role}`);
}

export async function createTestDb(): Promise<TestDb> {
  const db = await PGlite.create();
  await db.exec(await readFile(SHIM_URL, "utf8"));
  await db.exec(await readFile(MIGRATION_URL, "utf8"));
  await db.exec(await readFile(R3_MIGRATION_URL, "utf8"));
  return {
    db,
    asUser: (id) => switchRole(db, "authenticated", id),
    asService: () => switchRole(db, "service_role", ""),
    asAnon: () => switchRole(db, "anon", ""),
    reset: () => switchRole(db, "", ""),
  };
}
