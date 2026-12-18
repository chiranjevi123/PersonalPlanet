import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PP_E2E_PORT || 8123);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const PYTHON = process.env.PP_PYTHON || "python";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [
    ["list"],
    ...(process.env.CI ? [["github"]] : []),
    ["html", { open: "never" }],
  ],
  use: {
    baseURL: BASE_URL,
    // Record diagnostics only when a retry is needed: continuous video/trace
    // capture stalls WebGL readback on Windows CI software rendering.
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "off",
    permissions: ["clipboard-read", "clipboard-write"],
  },
  projects: [
    {
      name: "chromium",
      testIgnore: /mobile\.spec\.mjs/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mobile-chromium",
      testMatch: /mobile\.spec\.mjs/,
      use: { ...devices["Pixel 5"] },
    },
  ],
  webServer: {
    command: `${PYTHON} web/server.py --host 127.0.0.1 --port ${PORT} --db .e2e-data/globes.sqlite3 --rate-limit 300`,
    url: `${BASE_URL}/web/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: { PYTHONUNBUFFERED: "1" },
  },
});
