import { spawn } from "node:child_process";
import { test, expect } from "@playwright/test";

import { stubExternalApis } from "./fixtures.mjs";
import { disableServiceWorker } from "./helpers.mjs";

const PORT = Number(process.env.PP_BUILD_PORT || 8137);
const BASE = `http://127.0.0.1:${PORT}`;

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${BASE}/healthz`);
      if (response.ok) return;
    } catch {
      // Server still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Built-output server did not start.");
}

test.describe("minified build", () => {
  let server;

  test.beforeAll(async () => {
    const python = process.env.PP_PYTHON || "python";
    server = spawn(
      python,
      [
        "web/server.py", "--host", "127.0.0.1", "--port", String(PORT),
        "--db", ".e2e-data/build.sqlite3", "--rate-limit", "300",
        "--web-root", "build/web", "--root", "build",
      ],
      { cwd: process.cwd(), env: { ...process.env, PYTHONUNBUFFERED: "1" }, stdio: "ignore" },
    );
    await waitForServer();
  });

  test.afterAll(async () => {
    server?.kill();
  });

  test("built shell renders the globe from local assets only", async ({ page }) => {
    const external = [];
    page.on("request", (request) => {
      const url = request.url();
      if (/cdn\.jsdelivr|storage\.googleapis/i.test(url)) external.push(url);
    });

    await disableServiceWorker(page);
    await stubExternalApis(page);
    await page.goto(`${BASE}/web/`);
    await page.waitForFunction(
      () => document.getElementById("selectionTime")?.textContent !== "--:--",
      null,
      { timeout: 30_000 },
    );
    await expect(page.locator("#globeContainer canvas")).toHaveCount(1);
    expect(external).toEqual([]);

    const three = await page.request.get(`${BASE}/web/vendor/three.module.js`);
    expect(three.status()).toBe(200);
    expect((await three.text()).length).toBeGreaterThan(100_000);
  });
});
