import { depsFromEnv, runCommand } from "./app";

export async function main(argv: string[]): Promise<void> {
  try {
    const { exitCode, output } = await runCommand(argv, depsFromEnv(process.env));
    process.stdout.write(output);
    process.exitCode = exitCode;
  } catch (e) {
    // 教材が読めない・state に書けないなど、commands.jsonl にも残せないエラー
    process.stderr.write(`${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
    process.exitCode = 2;
  }
}

void main(process.argv.slice(2));
