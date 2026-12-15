import tailwind from "@tailwindcss/postcss";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";

/**
 * src/app/globals.css を、本番と同じ Tailwind（@tailwindcss/postcss）で CSS にする。
 * サーバーを立てずに、部品を本物のブラウザの配置で確かめるため（tests/browser から使う）。
 * クラス名は src の中を読んで集めるので、部品に足したクラスもそのまま入る。
 */
export async function tailwindCss(root: string = process.cwd()): Promise<string> {
  const from = join(root, "src", "app", "globals.css");
  const result = await postcss([tailwind({ base: root })]).process(readFileSync(from, "utf8"), { from });
  return result.css;
}
