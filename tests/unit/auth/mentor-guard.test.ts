import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";

/**
 * 見張り: メンターの画面（page.tsx）と操作（actions.ts）が、二段階認証を確かめる入口を通っているか。
 * 新しいページや action を足したときに、入口を通し忘れるとここで落ちる。
 */
const MENTOR_DIR = path.join(process.cwd(), "src/app/mentor");
const MFA_DIR = path.join(MENTOR_DIR, "mfa");

async function collect(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && (e.name === "page.tsx" || e.name === "actions.ts"))
    .map((e) => path.join(e.parentPath, e.name))
    .sort();
}

const files = await collect(MENTOR_DIR);
const isMfa = (f: string) => f === MFA_DIR || f.startsWith(MFA_DIR + path.sep);
const guarded = files.filter((f) => !isMfa(f));
const mfaFiles = files.filter(isMfa);
const rel = (f: string) => path.relative(process.cwd(), f);

describe("メンターの入口の見張り", () => {
  test("見張る対象が見つかる", () => {
    expect(guarded.map(rel)).toEqual(
      expect.arrayContaining([
        "src/app/mentor/page.tsx",
        "src/app/mentor/invite/actions.ts",
        "src/app/mentor/ai-check/actions.ts",
      ]),
    );
  });

  test.each(guarded.map(rel))("%s は requireMentor( か getMentorAccess( を通る", async (f) => {
    const body = await readFile(f, "utf8");
    expect(body.includes("requireMentor(") || body.includes("getMentorAccess(")).toBe(true);
  });

  test.each(files.map(rel))("%s は getUserRoleOrNull を使わない", async (f) => {
    const body = await readFile(f, "utf8");
    expect(body).not.toContain("getUserRoleOrNull");
  });

  // タスク3 の前は mfa のファイルが無いので空でよい
  test.each(mfaFiles.length ? mfaFiles.map(rel) : ["(なし)"])("%s は requireMentorSignedIn( を通る", async (f) => {
    if (f === "(なし)") return;
    const body = await readFile(f, "utf8");
    expect(body).toContain("requireMentorSignedIn(");
  });
});
