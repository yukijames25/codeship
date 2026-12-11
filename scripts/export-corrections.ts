// メンターが AI の判定を直した記録を、課題ごとに Markdown で書き出す。
// 訂正（AI とメンターの判定が違う）は、間違い方の保存庫や測定の例に足す候補になる。確認（同じ）は数だけ出す。
//
//   npm run grading:export-corrections                              画面（標準出力）に出す
//   npm run grading:export-corrections -- --out exports/corrections.md   ファイルに書く
//
// 本番の DB を管理用の鍵で読む。環境変数 NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SECRET_KEY を入れて動かす
// （例: `.env.local` を読みこんだシェルで動かす）。鍵の値は出さない。
// 学習者の考察やコードが入るので、--out はリポジトリに入らない場所（`exports/` は .gitignore 済み）に書く。
// 学習者がだれか（user_id・名前・メール）は読まず、出さない。提出は id の先頭 8 文字だけで示す。
//
// admin.ts は `import "server-only"` を持つので、package.json では `tsx --conditions=react-server` で動かす。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CORRECTION_COLUMNS,
  extractCorrections,
  formatCorrectionsMarkdown,
  type CorrectionSourceRow,
} from "../src/lib/grading/corrections-export";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "../src/lib/supabase/admin";
import { fetchAllRows } from "../src/lib/supabase/fetch-all-rows";

const USAGE = ["使い方:", "  npm run grading:export-corrections [-- --out <ファイル>]"].join("\n");

/** 引数を読む。--out だけ受け付ける */
export function parseExportArgs(argv: string[]): { out?: string } | { error: string } {
  let out: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === "--out") {
      if (value === undefined || value === "" || value.startsWith("--")) {
        return { error: "--out には書き出すファイルの場所を書いてください" };
      }
      out = value;
      i++;
    } else {
      return { error: `知らない引数です: ${flag}` };
    }
  }
  return out !== undefined ? { out } : {};
}

/**
 * メンターが判定した要素を含む提出を読む問い合わせ（from〜to 行目）。並びを決めて、ページの間で抜けないようにする。
 * judgments は jsonb なので、contains には JSON の文字列をわたす（JS の配列のままだと Postgres の配列の形になり、DB に断られる）。
 */
export function buildCorrectionsQuery(supabase: SupabaseClient, from: number, to: number) {
  return supabase
    .from("submissions")
    .select(CORRECTION_COLUMNS)
    .contains("judgments", JSON.stringify([{ by: "mentor" }]))
    .order("created_at")
    .order("id")
    .range(from, to);
}

/** --out が `exports/`（.gitignore 済み）の中かどうか。cwd はリポジトリの一番上のつもり */
export function isUnderExportsDir(out: string, cwd: string = process.cwd()): boolean {
  const rel = path.relative(path.join(cwd, "exports"), path.resolve(cwd, out));
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

async function main(): Promise<number> {
  const args = parseExportArgs(process.argv.slice(2));
  if ("error" in args) {
    console.error(`grading:export-corrections: ${args.error}\n${USAGE}`);
    return 1;
  }
  if (args.out !== undefined && !isUnderExportsDir(args.out)) {
    console.error(
      `grading:export-corrections: 注意: ${args.out} は exports/ の外です。学習者の考察やコードが入るので、git に入れないよう気をつけてください`,
    );
  }
  const supabase = createSupabaseAdminClient();
  const { data, error } = await fetchAllRows<CorrectionSourceRow>((from, to) =>
    buildCorrectionsQuery(supabase, from, to),
  );
  if (error) {
    console.error(`grading:export-corrections: 提出を読めませんでした（${error.code ?? "?"}: ${error.message}）`);
    return 1;
  }
  const markdown = formatCorrectionsMarkdown(extractCorrections(data));
  if (args.out === undefined) {
    process.stdout.write(markdown);
    return 0;
  }
  fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
  fs.writeFileSync(args.out, markdown);
  console.error(`grading:export-corrections: ${args.out} に書きました（提出 ${data.length} 件から）`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
}
