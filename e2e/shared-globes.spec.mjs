import { test, expect } from "@playwright/test";

import {
  closeSharedModal,
  disableServiceWorker,
  inviteUrl,
  latestSharedEntry,
  openApp,
  openSharedModal,
} from "./helpers.mjs";

test("owner creates a globe, guest joins in region mode, and the owner sees the update", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const suffix = Date.now();
  const globeName = `E2E Family ${suffix}`;
  const ownerName = `Aarav E2E ${suffix}`;
  const guestName = `Priya E2E ${suffix}`;

  await openApp(page);
  await openSharedModal(page);

  await page.fill("#sharedGlobeName", globeName);
  await page.fill("#sharedOwnName", ownerName);
  await page.fill("#sharedOwnCity", "Hyderabad|India");
  await page.selectOption("#sharedOwnMode", "city");
  await page.locator('#createSharedForm button[type="submit"]').click();

  await expect(page.locator("#sharedStatus")).toContainText("created", { timeout: 20_000 });
  await expect(page.locator("#sharedGlobeList .shared-row")).toHaveCount(1);
  await expect(page.locator("#sharedMembersList")).toContainText(ownerName);

  const entry = await latestSharedEntry(page);
  expect(entry?.globeId).toBeTruthy();
  expect(entry?.inviteCode).toBeTruthy();

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await disableServiceWorker(guest);
  try {
    await guest.goto(inviteUrl(baseURL, entry));
    await expect(guest.locator("#sharedModal")).toBeVisible();
    await expect(guest.locator("#sharedPreviewText")).toContainText(globeName, { timeout: 20_000 });

    await guest.fill("#sharedJoinName", guestName);
    await guest.fill("#sharedJoinCity", "Toronto|Canada");
    await guest.selectOption("#sharedJoinMode", "region");
    await guest.locator("#sharedJoinBtn").click();
    await expect(guest.locator("#sharedStatus")).toContainText("You joined", { timeout: 20_000 });
    await expect(guest.locator("#sharedMembersList")).toContainText(guestName);
    await expect(guest.locator("#sharedMembersList")).toContainText("Canada");
    expect(new URL(guest.url()).hash).toBe("");

    // Reopening refreshes immediately (no need to wait for the 15s poll).
    await closeSharedModal(page);
    await openSharedModal(page);
    await expect(page.locator("#sharedMembersList")).toContainText(guestName, { timeout: 20_000 });
    await expect(page.locator("#sharedMembersList")).toContainText("Canada");
    await expect(page.locator("#sharedActivity")).toContainText(`${guestName} joined`);

    // Guest switches from region-only to a city pin.
    await guest.fill("#sharedMyCity", "London|United Kingdom");
    await guest.selectOption("#sharedMyMode", "city");
    await guest.locator("#sharedSavePinBtn").click();
    await expect(guest.locator("#sharedStatus")).toContainText("My pin updated", { timeout: 20_000 });

    await closeSharedModal(page);
    await openSharedModal(page);
    await expect(page.locator("#sharedMembersList")).toContainText("London, United Kingdom", { timeout: 20_000 });

    // Owner recovery key is available locally.
    await page.locator('#sharedGlobeList [data-shared-action="recovery"]').click();
    await expect(page.locator("#sharedStatus")).toContainText("Recovery key", { timeout: 10_000 });

    // Owner removes the guest pin.
    await page.locator("#sharedMembersList [data-shared-member]").filter({ hasText: guestName }).click();
    await expect(page.locator("#sharedRemoveMemberBtn")).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await page.locator("#sharedRemoveMemberBtn").click();
    await expect(page.locator("#sharedStatus")).toContainText("Removed", { timeout: 20_000 });
    await expect(page.locator("#sharedMembersList")).not.toContainText(guestName);

    // Export own data (download is generated client-side from the API response).
    const downloadPromise = page.waitForEvent("download");
    await page.locator('#sharedGlobeList [data-shared-action="export"]').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain("personal-planet-my-data");

    // Rotate the member device token, then delete the globe as owner.
    await page.locator('#sharedGlobeList [data-shared-action="rotate-token"]').click();
    await expect(page.locator("#sharedStatus")).toContainText("new device token", { timeout: 20_000 });

    page.once("dialog", (dialog) => dialog.accept());
    await page.locator('#sharedGlobeList [data-shared-action="delete"]').click();
    await expect(page.locator("#sharedStatus")).toContainText("deleted", { timeout: 20_000 });
    await expect(page.locator("#sharedGlobeList .shared-row")).toHaveCount(0);
  } finally {
    await guestContext.close();
  }
});
