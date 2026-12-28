// S46.5 (#268): the public pages of the new app, signed out, phone and desktop. The flag is on for this file only.
import { expect, test } from "@playwright/test";

const API = `http://127.0.0.1:${Number(process.env.E2E_PORT ?? 4799)}`;

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ request }) => void (await request.post(`${API}/__e2e/features?mode=open&show=unifiedApp`)));
test.afterAll(async ({ request }) => void (await request.post(`${API}/__e2e/features?mode=open`)));

for (const width of [360, 1280])
  test(`landing, Terms, Privacy and delete data at ${width}px: they open signed out and every link works`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.goto("/");
    await expect(page.locator("#hero-h")).toContainText("a week of teaching posts out");
    await fits();
    const links = await page.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
    for (const href of links.filter((h) => h.startsWith("#"))) await expect(page.locator(href)).toHaveCount(1);
    for (const href of new Set(links.filter((h) => h.startsWith("/")))) expect(["/", "/login", "/signup", "/dashboard", "/privacy", "/terms", "/delete-data"]).toContain(href);
    for (const [name, heading] of [["Terms", "Terms of use"], ["Privacy", "Privacy policy"], ["Delete your data", "Delete your data"]] as const) {
      await page.locator("footer").getByRole("link", { name, exact: true }).click();
      await expect(page.locator("h1")).toHaveText(heading);
      await expect(page).toHaveTitle(new RegExp(name === "Privacy" ? "Privacy" : name));
      await fits();
    }
  });
