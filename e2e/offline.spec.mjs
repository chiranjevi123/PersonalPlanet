import { test, expect } from "@playwright/test";

import { USGS_FIXTURE, WEATHER_FIXTURE, stubExternalApis } from "./fixtures.mjs";
import { disableServiceWorker, openApp } from "./helpers.mjs";

test("offline banner appears and clears with connection state", async ({ page, context }) => {
  await openApp(page);
  await expect(page.locator("#connectionBanner")).toBeHidden();

  await context.setOffline(true);
  await expect(page.locator("#connectionBanner")).toBeVisible();
  await expect(page.locator("#connectionBanner")).toContainText("Offline");
  await expect(page.locator("#globeContainer canvas")).toBeVisible();
  await expect(page.locator("#selectionTime")).not.toHaveText("--:--");

  await context.setOffline(false);
  await expect(page.locator("#connectionBanner")).toBeHidden();
  await expect(page.locator("#toast")).toContainText("Back online");
});

test("weather failure shows an offline state and retries when back online", async ({ page }) => {
  await disableServiceWorker(page);
  await stubExternalApis(page);
  let weatherFails = true;
  await page.route("https://api.open-meteo.com/**", (route) => {
    if (weatherFails) return route.abort();
    return route.fulfill({ json: WEATHER_FIXTURE });
  });

  await page.goto("/web/");
  await page.waitForFunction(
    () => document.getElementById("selectionTime")?.textContent !== "--:--",
    null,
    { timeout: 30_000 },
  );
  await expect(page.locator("#selectionMeta")).toContainText("weather offline right now");

  weatherFails = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator("#selectionMeta")).toContainText("22°C", { timeout: 10_000 });
  await expect(page.locator("#selectionMeta")).toContainText("Mostly clear");
});

test("Earth Pulse shows unavailable state on failure and refreshes on retry", async ({ page }) => {
  await openApp(page);
  let quakeFails = true;
  await page.route("https://earthquake.usgs.gov/**", (route) => {
    if (quakeFails) return route.abort();
    return route.fulfill({ json: USGS_FIXTURE });
  });

  await page.locator("#layersBtn").click();
  await page.locator("#layerPulse").check();
  await expect(page.locator("#pulseStatus")).toContainText("Quakes unavailable right now", { timeout: 10_000 });

  quakeFails = false;
  await page.locator("#pulseRefreshBtn").click();
  await expect(page.locator("#pulseStatus")).toContainText("1 records", { timeout: 10_000 });
});

test("shared globe backend failure shows a clear error", async ({ page }) => {
  await openApp(page);
  await page.route("**/api/globes", (route) => route.abort());

  await page.locator("#peopleBtn").click();
  await page.locator("#openSharedBtn").click();
  await expect(page.locator("#sharedModal")).toBeVisible();

  await page.fill("#sharedGlobeName", "Offline Test");
  await page.fill("#sharedOwnName", "Tester");
  await page.fill("#sharedOwnCity", "Hyderabad|India");
  await page.locator('#createSharedForm button[type="submit"]').click();
  await expect(page.locator("#sharedStatus")).toContainText("Shared globe service is unreachable");
});
