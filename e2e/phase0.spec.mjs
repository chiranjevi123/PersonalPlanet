import { test, expect } from "@playwright/test";

import { openApp } from "./helpers.mjs";

test("phase 0: health endpoint, security headers and static lockdown", async ({ request, baseURL }) => {
  const health = await request.get(`${baseURL}/healthz`);
  expect(health.status()).toBe(200);
  expect((await health.json()).status).toBe("ok");
  expect(health.headers()["cache-control"]).toBe("no-store");

  const index = await request.get(`${baseURL}/web/`);
  expect(index.status()).toBe(200);
  const headers = index.headers();
  expect(headers["content-security-policy"]).toContain("default-src 'self'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["permissions-policy"]).toContain("camera=(self)");

  for (const path of [
    "/web/server.py",
    "/web/README.md",
    "/web/data/personal-planet.sqlite3",
    "/web/../README.md",
  ]) {
    const response = await request.get(`${baseURL}${path}`);
    expect(response.status(), path).toBe(404);
  }

  const privacy = await request.get(`${baseURL}/web/privacy.html`);
  expect(privacy.status()).toBe(200);
  expect(await privacy.text()).toContain("Third-party requests");
});

test("phase 0: modals trap focus and restore it on close", async ({ page }) => {
  await openApp(page);
  await page.locator("#peopleBtn").click();
  await expect(page.locator("#peopleDrawer")).toBeVisible();
  await page.locator("#addPersonBtn").click();
  await expect(page.locator("#personModal")).toBeVisible();

  await expect
    .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest("#personModal"))))
    .toBe(true);

  for (let index = 0; index < 20; index += 1) {
    await page.keyboard.press("Tab");
  }
  expect(
    await page.evaluate(() => Boolean(document.activeElement?.closest("#personModal"))),
  ).toBe(true);

  await page.keyboard.press("Escape");
  await expect(page.locator("#personModal")).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.id))
    .toBe("peopleBtn");
});
