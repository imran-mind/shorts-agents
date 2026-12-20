// E20 end to end: the public landing page at "/", the sign-in pages, and the routes that guard the dashboard.
import { expect, test } from "@playwright/test";

const SESSION = "e2e-fixture-session-token-0123456789abcdef"; // the fixture API's signed-in owner

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
});

test("landing: the headline, the SEO title, and Sign in / Get started lead to the sign-in pages", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Let's Go Social: Your social media, run by AI agents");
  await expect(page.locator("#hero-h")).toHaveText("Your social media, run by AI agents.");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /AI agents/);
  await expect(page.locator(".hero-media .hero-poster")).toBeVisible();
  await page.locator("#nav-signin").click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator("#login h1")).toHaveText("Sign in");
  await page.goBack();
  await expect(page.locator("#hero-h")).toBeVisible();
  await page.locator("#hero-start").click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.locator("#login h1")).toHaveText("Create your account");
  await expect(page.locator("#login-email")).toBeVisible();
});

test("landing: the navbar anchors scroll to each section; the FAQ opens and closes", async ({ page }) => {
  await page.goto("/");
  for (const [name, id] of [
    ["How it works", "#how"],
    ["Features", "#features"],
    ["Pricing", "#pricing"],
    ["FAQ", "#faq"],
  ] as const) {
    await page.locator(".nav-links").getByRole("link", { name }).click();
    await expect(page.locator(`${id} h2`)).toBeInViewport();
  }
  await expect(page.locator(".nav")).toHaveClass(/glass/);
  const first = page.locator("#faq details").first();
  await first.locator("summary").click();
  await expect(first).toHaveAttribute("open", "");
  await expect(first.locator(".a")).toBeVisible();
  await first.locator("summary").click();
  await expect(first).not.toHaveAttribute("open", "");
});

test("landing on a phone: the menu opens and closes, nothing scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await expect(page.locator("#hero-h")).toBeVisible();
  const burger = page.locator("#nav-burger");
  await expect(burger).toHaveAttribute("aria-expanded", "false");
  await burger.click();
  await expect(page.locator("#mnav")).toBeVisible();
  await expect(burger).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("#mnav")).toBeHidden();
  await burger.click();
  await page.locator("#mnav").getByRole("link", { name: "Features" }).click();
  await expect(page.locator("#mnav")).toBeHidden();
  await expect(page.locator("#features h2")).toBeInViewport();
  for (const y of [0, 1500, 3000, 6000]) {
    await page.evaluate((top) => scrollTo(0, top), y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
});

test("landing with reduced motion: the hero shows its poster, no video until Play video is pressed", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".hero-media .hero-poster")).toBeVisible();
  await expect(page.locator("video.hero-video")).toHaveCount(0);
  await page.locator(".hero-video-btn").click();
  await expect(page.locator("video.hero-video")).toHaveCount(1);
});

test("landing on a phone: the video button is clear of the text and can be pressed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const btn = page.locator(".hero-video-btn");
  await btn.click(); // Playwright fails this when another element would take the tap
  await expect(page.locator("video.hero-video")).toHaveCount(1);
  const note = (await page.locator(".hero-note").boundingBox())!;
  expect((await btn.boundingBox())!.y).toBeGreaterThanOrEqual(note.y + note.height);
});

test("routes: signed out, the dashboard sends you to sign in and back to where you were", async ({ page }) => {
  await page.goto("/dashboard/profile");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard%2Fprofile$/);
  await page.locator("#login-email").fill("owner@example.com");
  await page.locator("#b-send-code").click();
  await page.locator("#login-code").fill("123456");
  await page.locator("#b-verify").click();
  await expect(page).toHaveURL(/\/dashboard\/profile$/);
  await expect(page.locator("#pv")).toBeVisible();
});

test("routes: signed in, /login goes to the dashboard; old #/ addresses and unknown paths are moved", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "shorts_session", value: SESSION, url: baseURL!, httpOnly: true, sameSite: "Strict" }]);
  await page.addInitScript(() => localStorage.setItem("setupDone", "1"));
  await page.goto("/login");
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator("#picker")).toBeVisible(); // E35: the platform picker
  await page.goto("/#/profile?youtube=connected");
  await expect(page).toHaveURL(/\/dashboard\/profile\?youtube=connected$/);
  await expect(page.locator("#pv")).toBeVisible();
  // A refresh on a deep path still serves the app.
  await page.reload();
  await expect(page.locator("#pv")).toBeVisible();
  await page.goto("/no-such-page");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("#hero-h")).toBeVisible();
  // Sidebar links move between pages without a reload; Back works.
  await page.goto("/dashboard/profile");
  await page.locator('.nav a[data-page="analytics"]').click();
  await expect(page).toHaveURL(/\/dashboard\/analytics$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard\/profile$/);
  await expect(page.locator("#pv")).toBeVisible();
});
