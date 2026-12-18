import { test, expect } from "@playwright/test";

import { EXTERNAL_FEED_HOSTS } from "./fixtures.mjs";
import { openApp } from "./helpers.mjs";

test("external feeds are stubbed and weather renders from the fixture", async ({ page }) => {
  const externalHosts = new Set();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") externalHosts.add(url.hostname);
  });

  await openApp(page);
  await expect(page.locator("#selectionMeta")).toContainText("22°C", { timeout: 10_000 });
  expect([...externalHosts].filter((host) => !EXTERNAL_FEED_HOSTS.includes(host))).toEqual([]);
});
