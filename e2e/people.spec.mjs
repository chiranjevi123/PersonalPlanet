import { test, expect } from "@playwright/test";

import { openApp, PEOPLE_STORAGE_KEY } from "./helpers.mjs";

test("add a person, see relationship guidance, and keep them after reload", async ({ page }) => {
  await openApp(page);

  await page.locator("#peopleBtn").click();
  await expect(page.locator("#peopleDrawer")).toBeVisible();
  await page.locator("#addPersonBtn").click();
  await expect(page.locator("#personModal")).toBeVisible();

  await page.fill("#personName", "Priya E2E");
  await page.fill("#citySearch", "Toronto");
  const toronto = page.locator('#cityResults [data-city-key="Toronto|Canada"]');
  await expect(toronto).toBeVisible();
  await toronto.click();
  await expect(page.locator("#selectedCityText")).toContainText("Toronto");

  await page.locator("#personSaveBtn").click();
  await expect(page.locator("#personModal")).toBeHidden();

  await expect(page.locator("#selectionName")).toHaveText("Priya E2E");
  await expect(page.locator("#selectionPlace")).toContainText("Toronto");
  await expect(page.locator("#selectionCallTitle")).not.toBeEmpty();
  await expect(page.locator("#selectionSun")).toContainText("Sunrise");
  await expect(page.locator("#selectionLight")).not.toBeEmpty();

  const stored = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) || "[]"),
    PEOPLE_STORAGE_KEY,
  );
  expect(stored.some((person) => person.name === "Priya E2E" && person.cityKey === "Toronto|Canada")).toBe(true);

  await page.reload();
  await page.waitForFunction(
    () => document.getElementById("selectionTime")?.textContent !== "--:--",
    null,
    { timeout: 30_000 },
  );
  await page.locator("#peopleBtn").click();
  await expect(page.locator("#peopleList")).toContainText("Priya E2E");
  await expect(page.locator("#peopleList")).toContainText("Toronto");
});
