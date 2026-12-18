import { test, expect } from "@playwright/test";

import { openApp } from "./helpers.mjs";

test("manifest is valid and the app shell works offline after one visit", async ({ page, context }) => {
  await openApp(page, { serviceWorker: true });

  const manifest = await page.evaluate(async () => {
    const response = await fetch("./manifest.webmanifest");
    return {
      contentType: response.headers.get("content-type") || "",
      body: await response.json(),
    };
  });
  expect(manifest.contentType).toContain("application/manifest+json");
  expect(manifest.body.display).toBe("standalone");
  expect(manifest.body.icons.some((icon) => icon.purpose === "maskable")).toBe(true);

  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 20_000 })
    .toBe(true);

  await context.setOffline(true);
  try {
    await page.reload();
    await page.waitForFunction(
      () => document.getElementById("selectionTime")?.textContent !== "--:--",
      null,
      { timeout: 30_000 },
    );
    await expect(page.locator("#globeContainer canvas")).toBeVisible();
    await expect(page.locator("#selectionCallTitle")).not.toBeEmpty();
    await expect(page.locator("#installAppBtn")).toBeHidden();
  } finally {
    await context.setOffline(false);
  }
});
