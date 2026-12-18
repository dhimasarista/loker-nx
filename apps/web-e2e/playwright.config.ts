import { rmSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { BASE_URL, PORT, SERVER_ENV, TMP_DIR, WEB_DIR } from "./support/env";

// Fresh database and mailbox per run. Workers re-read this file, so only the
// main process (no TEST_WORKER_INDEX) may wipe it.
if (!process.env.TEST_WORKER_INDEX) {
  rmSync(TMP_DIR, { recursive: true, force: true });
}

/**
 * Production build of the web (`node server.mjs`, PLC runtime on the
 * simulator inside it) and a local SMTP sink, on one throwaway SQLite file. Tests share that
 * database, so they run one at a time.
 */
export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  // Generous: each sign-in runs scrypt, and CI machines are slow.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  globalSetup: "./support/global-setup.ts",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node server.mjs",
    cwd: WEB_DIR,
    url: `${BASE_URL}/login`,
    env: { ...SERVER_ENV, PORT: String(PORT), HOSTNAME: "127.0.0.1" },
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
