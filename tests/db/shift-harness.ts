import { readFile } from "node:fs/promises";
import { PGlite, type Results } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";

// シフトのアプリ（templates/shift-privacy）の SQL を、本物の Postgres（PGlite）で流すためのハーネス。
// codeship 自身の DB（supabase/migrations）とは別物。

const SHIM_URL = new URL("./auth-shim.sql", import.meta.url);
const TEMPLATE_DIR = new URL("../../templates/shift-privacy/", import.meta.url);
const V1_URL = new URL("../fixtures/shift-schema-v1.sql", import.meta.url);

export type ShiftDb = {
  db: PGlite;
  /** ログインした人（role authenticated, auth.uid() = id）として振る舞う */
  asUser(id: string): Promise<void>;
  /** 管理者（スーパーユーザー）に戻る */
  reset(): Promise<void>;
  /** templates/shift-privacy/ の SQL ファイルを管理者として流す。文ごとの結果を返す。失敗したら rollback してから投げる */
  run(sqlFile: string): Promise<Results[]>;
  /** auth.users に行を足す */
  addUser(id: string): Promise<void>;
};

async function switchRole(db: PGlite, role: string, sub: string) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]);
  if (role) await db.exec(`set role ${role}`);
}

export function readShiftSql(sqlFile: string): Promise<string> {
  return readFile(new URL(sqlFile, TEMPLATE_DIR), "utf8");
}

export async function createShiftDb(from: "fresh" | "v1"): Promise<ShiftDb> {
  const db = await PGlite.create({ extensions: { btree_gist } });
  await db.exec(await readFile(SHIM_URL, "utf8"));
  if (from === "fresh") {
    await db.exec(await readShiftSql("schema.sql"));
  } else {
    await db.exec(await readFile(V1_URL, "utf8"));
  }
  const reset = () => switchRole(db, "", "");
  return {
    db,
    asUser: (id) => switchRole(db, "authenticated", id),
    reset,
    run: async (sqlFile) => {
      await reset();
      const sql = await readShiftSql(sqlFile);
      try {
        return await db.exec(sql);
      } catch (error) {
        // ファイルの中の begin; のあとで止まると、トランザクションが開いたままになる
        await db.exec("rollback");
        throw error;
      }
    },
    addUser: async (id) => {
      await reset();
      await db.query("insert into auth.users(id, email) values ($1, $2)", [
        id,
        `${id}@example.test`,
      ]);
    },
  };
}
