// E46 S46.1 (#162): the new sign-in screen, signed out, with the flag on.
import { expect, test } from "@playwright/test";

const API = `http://127.0.0.1:${Number(process.env.E2E_PORT ?? 4799)}`;

test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ request }) => {
  await request.post(`${API}/__e2e/features?mode=open&show=unifiedApp`);
});
test.afterAll(async ({ request }) => {
  await request.post(`${API}/__e2e/features?mode=open`);
});

test("play and stop, links, no price set hides the sentence, works at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/login");
  await expect(page.locator("#signin h1")).toHaveText("One idea in. A week of teaching posts out.");
  await page.locator("#si-play").click();
  await expect(page.locator("#si-video")).toHaveAttribute("data-playing", "true");
  await page.locator("#si-play").click();
  await expect(page.locator("#si-video")).toHaveAttribute("data-playing", "false");
  await expect(page.locator("#si-price")).toHaveCount(0);
  await expect(page.locator("#signin")).not.toContainText("[");
  await expect(page.locator("#login-email")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.locator("#signin a[href='/terms']").last().click();
  await expect(page).toHaveURL(/\/terms$/);
});
