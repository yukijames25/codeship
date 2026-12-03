import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/browser",
  // smoke.spec.ts は本番に向けて流す通し確認。E2E_BASE_URL があるときだけ対象にする
  testIgnore: process.env.E2E_BASE_URL ? [] : ["**/smoke.spec.ts"],
  use: { trace: "off" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
