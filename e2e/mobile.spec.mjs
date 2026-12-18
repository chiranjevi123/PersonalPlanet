import { test, expect } from "@playwright/test";

import { stubExternalApis } from "./fixtures.mjs";
import { openApp, openExplore } from "./helpers.mjs";

test("mobile layout keeps panels and the mission card inside the viewport", async ({ page }) => {
  await openApp(page);
  await expect(page.locator("#globeContainer canvas")).toBeVisible();

  await page.locator("#peopleBtn").click();
  await expect(page.locator("#peopleDrawer")).toBeVisible();
  await expect(page.locator("#addPersonBtn")).toBeVisible();
  await page.locator("#closePeopleBtn").click();

  await page.locator("#layersBtn").click();
  await expect(page.locator("#layersPanel")).toBeVisible();
  await page.locator("#closeLayersBtn").click();

  await openExplore(page);
  const viewport = page.viewportSize();
  const cardBox = await page.locator("#missionCard").boundingBox();
  expect(cardBox).not.toBeNull();
  expect(cardBox.x).toBeGreaterThanOrEqual(0);
  expect(cardBox.y).toBeGreaterThanOrEqual(0);
  expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(viewport.width + 1);

  await page.locator("#missionMinimizeBtn").click();
  const pillBox = await page.locator("#missionRestoreBtn").boundingBox();
  expect(pillBox).not.toBeNull();
  expect(pillBox.x).toBeGreaterThanOrEqual(0);
  expect(pillBox.x + pillBox.width).toBeLessThanOrEqual(viewport.width + 1);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("Pixel 5 performance budget: shell loads within budget on a throttled CPU", async ({ page, context }) => {
  const cdp = await context.newCDPSession(page);
  await page.addInitScript(() => {
    window.__ppLongTasks = [];
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__ppLongTasks.push(entry.duration);
      }).observe({ type: "longtask", buffered: true });
    } catch {
      // Long-task entries are unavailable in some browsers; byte and boot budgets still apply.
    }
  });
  await stubExternalApis(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const started = Date.now();
  let metrics;
  try {
    await page.goto("/web/");
    await page.waitForFunction(
      () => document.getElementById("selectionTime")?.textContent !== "--:--",
      null,
      { timeout: 30_000 },
    );
    await expect(page.locator("#globeContainer canvas")).toBeVisible();
    metrics = await page.evaluate(() => {
      const navigation = performance.getEntriesByType("navigation")[0];
      const resources = performance.getEntriesByType("resource");
      const sum = (entries, key) => entries.reduce((total, entry) => total + (Number(entry[key]) || 0), 0);
      const scripts = resources.filter((entry) => /\.m?js$/.test(new URL(entry.name).pathname));
      const longTasks = window.__ppLongTasks || [];
      return {
        bootInteractiveMs: Math.round(performance.now()),
        domContentLoadedMs: Math.round(navigation?.domContentLoadedEventEnd || 0),
        loadMs: Math.round(navigation?.loadEventEnd || 0),
        scriptBytes: sum(scripts, "decodedBodySize"),
        totalBytes: sum(resources, "decodedBodySize") + (navigation?.decodedBodySize || 0),
        requestCount: resources.length + 1,
        longTasks: longTasks.length,
        longestTaskMs: Math.round(Math.max(0, ...longTasks)),
      };
    });
  } finally {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  }
  const wallBootMs = Date.now() - started;

  // Budgets cover the unminified source served by the dev server (stricter than build/).
  // Timing limits leave headroom for slower shared CI runners under 4x CPU throttling.
  expect(metrics.scriptBytes).toBeLessThanOrEqual(1_800_000);
  expect(metrics.totalBytes).toBeLessThanOrEqual(7_000_000);
  expect(wallBootMs).toBeLessThanOrEqual(12_000);
  expect(metrics.longestTaskMs).toBeLessThanOrEqual(2_500);
});
