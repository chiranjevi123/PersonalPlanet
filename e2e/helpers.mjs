import { expect } from "@playwright/test";

import { stubExternalApis } from "./fixtures.mjs";

export const SHARED_REGISTRY_KEY = "personal-planet-shared-globes-v1";
export const PEOPLE_STORAGE_KEY = "personal-planet-people-v2";

export async function disableServiceWorker(page) {
  await page.addInitScript(() => {
    try {
      Object.defineProperty(ServiceWorkerContainer.prototype, "register", {
        configurable: true,
        value: () => Promise.reject(new DOMException("Service worker disabled in tests", "NotSupportedError")),
      });
    } catch {
      // Service workers are unavailable in this browser context.
    }
  });
}

export async function openApp(page, { serviceWorker = false } = {}) {
  if (!serviceWorker) await disableServiceWorker(page);
  await stubExternalApis(page);
  await page.goto("/web/");
  await page.waitForFunction(
    () => document.getElementById("selectionTime")?.textContent !== "--:--",
    null,
    { timeout: 30_000 },
  );
  await expect(page.locator("#app")).toBeVisible();
}

export async function openSelection(page) {
  if (!(await page.locator("#selectionSheet").isVisible())) {
    await page.locator("#selectionLauncher").click();
  }
  await expect(page.locator("#selectionSheet")).toBeVisible();
}

export async function openExplore(page) {
  await openSelection(page);
  await page.locator("#missionBtn").click();
  await expect(page.locator("#missionCard")).toBeVisible();
}

export async function openSharedModal(page) {
  await page.locator("#peopleBtn").click();
  await expect(page.locator("#peopleDrawer")).toBeVisible();
  await page.locator("#openSharedBtn").click();
  await expect(page.locator("#sharedModal")).toBeVisible();
}

export async function closeSharedModal(page) {
  await page.locator("#closeSharedBtn").click();
  await expect(page.locator("#sharedModal")).toBeHidden();
}

export async function sharedRegistry(page) {
  return page.evaluate((key) => {
    try {
      return JSON.parse(localStorage.getItem(key) || "[]");
    } catch {
      return [];
    }
  }, SHARED_REGISTRY_KEY);
}

export async function latestSharedEntry(page) {
  const entries = await sharedRegistry(page);
  return entries.length ? entries[entries.length - 1] : null;
}

export function inviteUrl(baseURL, entry) {
  const globeId = encodeURIComponent(entry.globeId);
  const code = encodeURIComponent(entry.inviteCode);
  return `${baseURL}/web/#shared=${globeId}.${code}`;
}

export async function waitForMissionComplete(page) {
  for (let stop = 0; stop < 12; stop += 1) {
    const eyebrow = await page.locator("#missionEyebrow").textContent();
    if (eyebrow?.trim() === "Mission complete") return;
    await page.locator("#missionNextBtn").click();
  }
  throw new Error("Mission did not reach completion within 12 stops");
}
