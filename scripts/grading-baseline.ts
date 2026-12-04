import { chromium } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { setupRunnerPage } from "../tests/helpers/browser-runner";
import { BASELINE_PATH, baselineCases, recordFor, type BaselineRecord } from "../tests/helpers/grading-baseline";

/** 1〜2週目の採点の基準線を書く。実行の仕組みを変える前に1回だけ動かす */
async function main(): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await setupRunnerPage(page);
    const out: Record<string, BaselineRecord> = {};
    for (const c of baselineCases()) out[c.key] = await recordFor(page, c);
    writeFileSync(BASELINE_PATH, JSON.stringify(out, null, 2) + "\n");
    console.log(`${Object.keys(out).length} 件を ${BASELINE_PATH} に書きました`);
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
