// S45.2 (#156): the shared parts and states of the new app, on /dashboard/parts.
import { expect, test } from "@playwright/test";

const SESSION = "e2e-fixture-session-token-0123456789abcdef";
const API = `http://127.0.0.1:${Number(process.env.E2E_PORT ?? 4799)}`;

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page, baseURL, request }) => {
  await request.post(`${API}/__e2e/features?mode=open&show=unifiedApp`);
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.context().addCookies([{ name: "shorts_session", value: SESSION, url: baseURL!, httpOnly: true, sameSite: "Strict" }]);
  await page.goto("/dashboard/parts");
  await expect(page.locator("#u-parts")).toBeVisible();
});

test.afterAll(async ({ request }) => {
  await request.post(`${API}/__e2e/features?mode=open`);
});

test("dialog by keyboard: focus stays inside, Escape closes and focus returns; Undo brings the item back", async ({ page }) => {
  await page.locator("#p-delete").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#confirm-cancel")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#confirm-ok")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#confirm-cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#confirm")).toHaveCount(0);
  await expect(page.locator("#p-delete")).toBeFocused();
  await page.keyboard.press("Enter");
  await page.locator("#confirm-ok").click();
  await expect(page.locator("#p-items li")).toHaveCount(0);
  await page.locator("#sidenav a[data-page=posts]").click();
  await page.locator("#undo-btn").click();
  await expect(page).toHaveURL(/\/dashboard\/parts$/);
  await expect(page.locator("#undo")).toHaveCount(0);
});

test("phone: no sideways scroll, every control is at least 44 px high", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.reload();
  await expect(page.locator("#u-parts")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const low = await page.locator("#u-parts :is(button, select, label.utick, label.utoggle, input:not([type=checkbox]))").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.outerHTML.slice(0, 80)));
  expect(low).toEqual([]);
});

test("slow answer, then server error with Try again", async ({ page }) => {
  let fail = true;
  await page.route("**/api/config/public", async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await (fail ? route.fulfill({ status: 500, json: { error: "boom" } }) : route.continue());
  });
  await page.locator("#p-load").click();
  await expect(page.locator("#state-loading")).toBeVisible();
  await expect(page.locator("#state-error")).toContainText("We could not load this");
  fail = false;
  await page.locator("#state-retry").click();
  await expect(page.locator("#p-loaded")).toBeVisible();
});

test("no internet, and an address that doesn't exist", async ({ page, context }) => {
  await context.setOffline(true);
  await expect(page.locator("#state-offline")).toBeVisible();
  await context.setOffline(false);
  await expect(page.locator("#state-offline")).toHaveCount(0);
  await page.goto("/dashboard/nothing-here");
  await expect(page.locator("#state-notfound")).toBeVisible();
});

test("session ended while typing: sign in again, same screen, nothing lost", async ({ page, context, baseURL }) => {
  await page.locator("#p-typed").fill("half a sentence");
  await context.clearCookies();
  await expect(page.locator("#state-signedout")).toBeVisible({ timeout: 10_000 });
  await context.addCookies([{ name: "shorts_session", value: SESSION, url: baseURL!, httpOnly: true, sameSite: "Strict" }]);
  await expect(page.locator("#state-signedout")).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator("#p-typed")).toHaveValue("half a sentence");
  await expect(page).toHaveURL(/\/dashboard\/parts$/);
});
