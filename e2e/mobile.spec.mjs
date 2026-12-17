import { test, expect } from "@playwright/test";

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
