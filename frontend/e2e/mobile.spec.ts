// #17: the whole site on phones and tablets: no sideways scrolling at any target width, the phone's bottom tab bar
// and More sheet, the tablet's icon rail, 44 px tap targets, 16 px inputs, the step list instead of the graph, the
// web app manifest. Screenshots of every key route at 375, 768 and 1280 px go to test-results/screens/ (artifacts).
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const shot = (name: string) => join(test.info().project.outputDir, "screens", `${name}.png`);

const SESSION = "e2e-fixture-session-token-0123456789abcdef";
const PUBLIC = ["/", "/login", "/signup", "/privacy", "/terms"];
const DASH = ["home", "li-setup", "li-profile", "li-rhythm", "li-calendar", "profile", "create", "studio", "runs", "drafts", "analytics", "comments", "guide", "admin"].map((p) => `/dashboard/${p}`);
const WIDTHS = [360, 375, 390, 430, 768, 1024, 1280];

async function signIn(page: Page, baseURL: string) {
  await page.context().addCookies([{ name: "shorts_session", value: SESSION, url: baseURL, httpOnly: true, sameSite: "Strict" }]);
  await page.addInitScript(() => localStorage.setItem("setupDone", "1"));
}
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
});

test("no page scrolls sideways at any target width (public pages signed out)", async ({ page }) => {
  test.setTimeout(120_000);
  for (const w of WIDTHS)
    for (const path of PUBLIC) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await sideways(page), `${path} at ${w}px`).toBeLessThanOrEqual(0);
      if ([375, 768, 1280].includes(w)) await page.screenshot({ path: shot(`${w}${path === "/" ? "-home" : path.replace(/\//g, "-")}`), fullPage: true });
    }
});

test("no dashboard page scrolls sideways at any target width", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await signIn(page, baseURL!);
  for (const w of WIDTHS)
    for (const path of DASH) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto(path);
      await expect(page.locator(".page")).toBeVisible();
      await page.waitForTimeout(300);
      expect(await sideways(page), `${path} at ${w}px`).toBeLessThanOrEqual(0);
      if ([375, 768, 1280].includes(w)) await page.screenshot({ path: shot(`${w}${path.replace(/\//g, "-")}`), fullPage: true });
    }
});

test("phone: a bottom tab bar and a top bar instead of the sidebar; More opens a sheet with the rest", async ({ page, baseURL }) => {
  await signIn(page, baseURL!);
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto("/dashboard/create");
  await expect(page.locator(".sidebar")).toBeHidden();
  await expect(page.locator("#appbar-title")).toHaveText("Create videos");
  const tabs = page.locator("#tabbar");
  await expect(tabs).toBeVisible();
  await expect(tabs.locator('[data-tab="create"]')).toHaveAttribute("aria-current", "page");
  for (const box of await tabs.locator("a, button").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON())))
    expect(box.height).toBeGreaterThanOrEqual(44);
  // Tabs navigate.
  await tabs.locator('[data-tab="drafts"]').click();
  await expect(page).toHaveURL(/\/dashboard\/drafts/);
  await expect(page.locator("#appbar-title")).toHaveText("Video drafts");

  // More: the other sections and Log out; Escape and a tap outside close it; the page behind doesn't scroll.
  await page.locator("#tab-more").click();
  const sheet = page.locator("#more-sheet");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Analytics" })).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Comments" })).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Users" })).toBeVisible(); // the owner
  await expect(sheet.getByRole("button", { name: "Log out" })).toBeVisible();
  await expect(page.locator("body")).toHaveClass(/locked/);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(page.locator("body")).not.toHaveClass(/locked/);
  await page.locator("#tab-more").click();
  await page.mouse.click(180, 40); // the dimmed page above the sheet
  await expect(sheet).toBeHidden();
  // Navigating from it closes it and marks More as where you are.
  await page.locator("#tab-more").click();
  await sheet.getByRole("link", { name: "Analytics" }).click();
  await expect(page).toHaveURL(/\/dashboard\/analytics/);
  await expect(sheet).toBeHidden();
  await expect(page.locator("#tab-more")).toHaveAttribute("aria-current", "page");
});

test("phone: tap targets are at least 44 px and inputs 16 px (no iOS zoom)", async ({ page, baseURL }) => {
  await signIn(page, baseURL!);
  await page.setViewportSize({ width: 375, height: 800 });
  for (const path of ["/dashboard/create", "/dashboard/profile", "/dashboard/drafts", "/dashboard/runs", "/dashboard/admin", "/dashboard/comments", "/dashboard/guide"]) {
    await page.goto(path);
    await expect(page.locator(".page")).toBeVisible();
    await page.waitForTimeout(300);
    const bad = await page.evaluate(() =>
      [...document.querySelectorAll("main button, main select, main input:not([type=checkbox]):not([type=radio]):not([type=hidden]), main textarea, main [role=tab]")]
        .filter((e) => (e as HTMLElement).offsetParent !== null)
        .flatMap((e) => {
          const b = e.getBoundingClientRect();
          const size = parseFloat(getComputedStyle(e).fontSize);
          const name = `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""} "${(e.textContent ?? "").trim().slice(0, 20)}"`;
          return [...(b.height < 44 ? [`${name} is ${Math.round(b.height)} px tall`] : []), ...(e.matches("input, select, textarea") && size < 16 ? [`${name} font ${size}px`] : [])];
        }),
    );
    expect(bad, path).toEqual([]);
  }
});

test("phone: Video generation lists the steps instead of the graph; a step shows what it made; one video's page has Back", async ({ page, baseURL }) => {
  await signIn(page, baseURL!);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/dashboard/runs");
  await expect(page.locator("#stage")).toBeHidden();
  await expect(page.locator("#msteps")).toBeVisible();
  await expect(page.locator('#msteps li[data-s="done"]').first()).toBeVisible();
  await page.locator("#m-script").click();
  await expect(page.locator("#m-script")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#info")).toContainText("Script");
  await page.goto("/dashboard/runs?run=2026-12-03");
  await page.locator(".appback").click();
  await expect(page).toHaveURL(/\/dashboard\/drafts\?show=all/);
});

test("tablet: the sidebar is an icon rail with names; desktop keeps the full sidebar", async ({ page, baseURL }) => {
  await signIn(page, baseURL!);
  await page.setViewportSize({ width: 820, height: 1000 });
  await page.goto("/dashboard/profile");
  await expect(page.locator("#tabbar")).toBeHidden();
  await expect(page.locator('.nav a[data-page="create"] span')).toBeHidden();
  await expect(page.getByRole("link", { name: "Create videos" })).toHaveAttribute("title", "Create videos");
  expect((await page.locator(".sidebar").boundingBox())!.width).toBeLessThan(80);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('.nav a[data-page="create"] span')).toBeVisible();
  await expect(page.locator("#appbar")).toBeHidden();
});

test("web app manifest: linked, named, with 192 and 512 icons", async ({ page }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const m = (await (await page.request.get(href!)).json()) as { name: string; icons: { sizes: string }[]; display: string };
  expect([m.name, m.display]).toEqual(["Let's Go Social", "standalone"]);
  expect(m.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  expect((await page.request.get("/icon-512.png")).ok()).toBe(true);
});
