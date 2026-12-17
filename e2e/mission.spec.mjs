import { test, expect } from "@playwright/test";

import { openApp, openExplore, waitForMissionComplete } from "./helpers.mjs";

test("Explore mission card can be minimized, restored and ended", async ({ page }) => {
  await openApp(page);
  await openExplore(page);

  await expect(page.locator("#missionMinimizeBtn")).toBeVisible();
  await expect(page.locator("#missionEndBtn")).toHaveText("End");

  await page.locator("#missionMinimizeBtn").click();
  await expect(page.locator("#missionCard")).toBeHidden();
  await expect(page.locator("#missionRestoreBtn")).toBeVisible();
  await expect(page.locator("#missionRestoreBtn")).toContainText("Resume mission");

  await page.locator("#missionRestoreBtn").click();
  await expect(page.locator("#missionCard")).toBeVisible();
  await expect(page.locator("#missionRestoreBtn")).toBeHidden();

  await page.locator("#missionEndBtn").click();
  await expect(page.locator("#missionCard")).toBeHidden();
  await expect(page.locator("#missionRestoreBtn")).toBeHidden();
});

test("Explore mission card closes with Escape and after completion", async ({ page }) => {
  await openApp(page);
  await openExplore(page);

  await page.keyboard.press("Escape");
  await expect(page.locator("#missionCard")).toBeHidden();

  await openExplore(page);
  await waitForMissionComplete(page);
  await expect(page.locator("#missionEyebrow")).toHaveText("Mission complete");
  await expect(page.locator("#missionEndBtn")).toHaveText("Close");

  await page.locator("#missionMinimizeBtn").click();
  await expect(page.locator("#missionCard")).toBeHidden();
  await expect(page.locator("#missionRestoreBtn")).toContainText("Tour complete");

  await page.locator("#missionRestoreBtn").click();
  await expect(page.locator("#missionCard")).toBeVisible();
  await page.locator("#missionEndBtn").click();
  await expect(page.locator("#missionCard")).toBeHidden();
  await expect(page.locator("#missionRestoreBtn")).toBeHidden();
});
