import { test, expect } from "@playwright/test";

import { openApp } from "./helpers.mjs";

test("accessibility: controls are named, tabs support arrow keys, and skip link works", async ({ page }) => {
  await openApp(page);

  const auditIssues = await page.evaluate(() => {
    const visible = (el) => !el.hidden && !el.closest("[hidden]") && el.getClientRects().length > 0;
    const nameOf = (el) => (el.getAttribute("aria-label") || "").trim()
      || (el.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" ").trim()
      || [...(el.labels || [])].map((label) => label.textContent || "").join(" ").trim()
      || (el.textContent || "").trim();
    const issues = [];
    for (const el of document.querySelectorAll("button, input, select, textarea")) {
      if (!visible(el)) continue;
      if (!nameOf(el)) issues.push(`${el.tagName.toLowerCase()}#${el.id || el.className || el.name}`);
    }
    for (const tab of document.querySelectorAll('[role="tab"]')) {
      if (!tab.hasAttribute("aria-selected")) {
        issues.push(`tab without aria-selected: ${tab.id || tab.dataset.style || tab.dataset.pulseLayer}`);
      }
    }
    return issues;
  });
  expect(auditIssues).toEqual([]);

  // Skip link is first in tab order and moves focus to the globe stage.
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip-link")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#stage")).toBeFocused();

  // Mode tabs support arrow-key navigation and keep aria-selected in sync.
  await page.locator("#touchModeBtn").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#handModeBtn")).toBeFocused();
  await expect(page.locator("#handModeBtn")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#handPanel")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#touchModeBtn")).toBeFocused();
  await expect(page.locator("#touchModeBtn")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#handPanel")).toBeHidden();

  // Earth Pulse tabs expose tab semantics and respond to arrow/Home/End keys.
  await page.locator("#layersBtn").click();
  await page.locator('[data-pulse-layer="earthquakes"]').focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('[data-pulse-layer="wildfires"]')).toBeFocused();
  await expect(page.locator('[data-pulse-layer="wildfires"]')).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(page.locator('[data-pulse-layer="air_quality"]')).toBeFocused();
  await expect(page.locator('[data-pulse-layer="air_quality"]')).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("#layersPanel")).toBeHidden();
  await expect(page.locator("#layersBtn")).toHaveAttribute("aria-expanded", "false");

  // Gesture cheat-sheet tabs use the same roving tab semantics.
  await page.locator("#handModeBtn").click();
  await page.locator("#cheatSheetBtn").click();
  await expect(page.locator("#cheatSheet")).toBeVisible();
  await page.locator('.cheat-tab[data-style="one"]').focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('.cheat-tab[data-style="two"]')).toBeFocused();
  await expect(page.locator('.cheat-tab[data-style="two"]')).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("#cheatSheet")).toBeHidden();
  await page.locator("#touchModeBtn").click();

  // People search is labelled and the terms page is linked from the drawer.
  await page.locator("#peopleBtn").click();
  await expect(page.locator("#peopleSearch")).toHaveAttribute("aria-label", "Search a person or city");
  await expect(page.locator('#peopleDrawer a[href="./terms.html"]')).toBeVisible();
});
