// E21: the dashboard with the site's real feature config (backend/config/features.yml): only the enabled voices and
// models, fixed fields for single options, no key boxes or Telegram, hidden pages redirect, and the YouTube badge.
// The fixture API switches its config for these tests (POST /__e2e/features) and back to everything-open after.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const SESSION = "e2e-fixture-session-token-0123456789abcdef";
const API = `http://127.0.0.1:${Number(process.env.E2E_PORT ?? 4799)}`;

const features = (request: APIRequestContext, mode: "real" | "open", hide: string[] = []) =>
  request.post(`${API}/__e2e/features?mode=${mode}${hide.length ? `&hide=${hide.join(",")}` : ""}`);

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page, baseURL, request }) => {
  await features(request, "real");
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.context().addCookies([{ name: "shorts_session", value: SESSION, url: baseURL!, httpOnly: true, sameSite: "Strict" }]);
  await page.addInitScript(() => localStorage.setItem("setupDone", "1"));
});

test.afterAll(async ({ request }) => {
  await features(request, "open");
});

async function profile(page: Page) {
  await page.goto("/dashboard/profile");
  await expect(page.locator("#aset")).toBeVisible();
}

test("audio: only the enabled voices; Fish's one model is a fixed field tagged Most affordable; no key box", async ({ page }) => {
  await profile(page);
  // The fixture's saved voice is Google, turned off here: it shows (and runs) as the default, Fish.
  await expect(page.locator("select#a-engine")).toHaveValue("fish");
  await expect(page.locator("select#a-engine option")).toHaveText([/Fish/, /Kokoro/]);
  await expect(page.locator("#a-fish-model.fixed")).toContainText("S3 Pro (free)");
  await expect(page.locator("#a-fish-model .tag")).toHaveText("Most affordable");
  await expect(page.locator("#a-key")).toHaveCount(0);
  await expect(page.locator("#aset")).not.toContainText("API key");
});

test("AI writer: Claude, OpenAI and Gemini, each on its cheapest model; video model fixed to Sonnet", async ({ page }) => {
  await page.goto("/dashboard/setup"); // S19.9: the AI choice is on Set up only
  await expect(page.locator("#ai-provider option")).toHaveText(["Claude", "OpenAI", "Gemini"]);
  await expect(page.locator("#ai-provider")).toHaveValue("claude");
  await expect(page.locator("#ai-model.fixed")).toContainText("Haiku");
  await expect(page.locator("#ai-model .tag")).toHaveText("Most affordable");
  await page.locator("#ai-provider").selectOption("gemini");
  await expect(page.locator("#ai-model.fixed")).toContainText(/gemini-3\.5-flash-lite|Gemini 3\.5 Flash-Lite/i);
  await page.locator("#ai-provider").selectOption("openai");
  await expect(page.locator("#ai-model.fixed")).toContainText(/luna/i);
  await expect(page.locator("#ai-key")).toHaveCount(0);
  await profile(page);
  await expect(page.locator("#ai-provider")).toHaveCount(0);
  await expect(page.locator("#set-vmodel.fixed")).toContainText("Sonnet");
});

test("no key boxes, no Telegram, no Check my keys anywhere", async ({ page }) => {
  await profile(page);
  await expect(page.locator("#conns")).toHaveCount(0);
  await expect(page.locator("#p-setup")).toHaveCount(0); // nothing to set up there with the site's keys
  for (const sel of ['[data-conn="telegram"]', '[data-conn="youtubeLogin"]', "#tg-token", "#ai-key", "#a-key", "#out-check-keys"]) await expect(page.locator(sel)).toHaveCount(0);
  await expect(page.locator("main.main")).not.toContainText("Telegram");
  await page.goto("/dashboard/setup");
  await expect(page.locator('[data-step="youtubeLogin"]')).toContainText("Connect YouTube");
  await expect(page.locator('[data-step="ai"]')).toBeVisible();
  await expect(page.locator('[data-step="telegram"]')).toHaveCount(0);
  await expect(page.locator("#setup-count")).toHaveText(/of 2 connected\./);
  await expect(page.locator("main.main")).not.toContainText("Telegram");
});

test("a hidden page or section link goes to the plain Profile", async ({ page, request }) => {
  await page.goto("/dashboard/profile?sec=telegram");
  await expect(page).toHaveURL(/\/dashboard\/profile$/);
  await page.goto("/dashboard/profile?sec=audio");
  await expect(page).toHaveURL(/sec=audio$/);
  await features(request, "real", ["setupPage"]);
  await page.goto("/dashboard/setup");
  await expect(page).toHaveURL(/\/dashboard\/profile$/);
  await expect(page.locator("#yt")).toBeVisible();
});

test("YouTube badge: connected, reconnect and none come from the backend's real check", async ({ page }) => {
  let status = "connected";
  await page.route("**/api/state*", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({ response: res, json: { ...body, youtube: { status } } });
  });
  await profile(page);
  await expect(page.locator('#yt[data-status="connected"]')).toContainText("YouTube connected");
  status = "reconnect";
  await page.reload();
  await expect(page.locator('#yt[data-status="reconnect"] h2')).toHaveText("Reconnect YouTube");
  await expect(page.locator("#b-yt-connect")).toHaveText("Reconnect YouTube");
  status = "none";
  await page.reload();
  await expect(page.locator('#yt[data-status="none"] #b-yt-connect')).toHaveText("Connect YouTube");
});

test("phone width: the Profile never scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await profile(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("LinkedIn on (E35/E36, launched): /dashboard/home is the platform picker", async ({ page }) => {
  await page.goto("/dashboard/home");
  await expect(page.locator("#pick-linkedin")).toBeVisible();
  await expect(page.locator("#pick-shorts")).toBeVisible();
});

test("LinkedIn off (sections.linkedin: false): /dashboard is the studio and LinkedIn pages go there too", async ({ page, request }) => {
  await features(request, "real", ["linkedin"]);
  await page.goto("/dashboard");
  await expect(page.locator("#picker")).toHaveCount(0);
  await expect(page.locator("#crumbs")).toContainText("Shorts Agent");
  await page.goto("/dashboard/li-calendar");
  await expect(page.locator("#crumbs")).toContainText("Video generation");
  await expect(page.locator("#ws-switch")).toHaveCount(0);
});
