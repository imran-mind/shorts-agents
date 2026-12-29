// The one linked test of the new app (issue #153): each story adds a step, so the last one walks from sign in to
// results. The flag is on for this file only.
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
});

test.afterAll(async ({ request }) => {
  await request.post(`${API}/__e2e/features?mode=open`);
});

const PAGES = ["create", "posts", "calendar", "results", "accounts", "settings"];

test("step 1 (S45.1): signed in, Create opens; all 6 menu items; Back, Forward and refresh", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard\/create$/);
  const menu = page.locator("#sidenav a");
  await expect(menu).toHaveText(["Create", "Posts", "Calendar", "Results", "Accounts", "Settings"]);
  for (const id of PAGES) {
    await page.locator(`#sidenav a[data-page=${id}]`).click();
    await expect(page.locator(`#u-${id}`)).toBeVisible();
    await expect(page.locator("#sidenav [aria-current=page]")).toHaveAttribute("data-page", id);
  }
  await page.goBack();
  await expect(page.locator("#u-accounts")).toBeVisible();
  await page.goForward();
  await expect(page.locator("#u-settings")).toBeVisible();
  await page.reload();
  await expect(page.locator("#u-settings")).toBeVisible();
});

test("step 1 on a phone: 5 tabs, Accounts is a row in Settings, no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/dashboard");
  await expect(page.locator("#tabbar a")).toHaveText(["Create", "Posts", "Calendar", "Results", "Settings"]);
  await page.locator("#tabbar a[data-tab=settings]").click();
  await page.locator("#u-row-accounts").click();
  await expect(page.locator("#u-accounts")).toBeVisible();
  await expect(page.locator("#tabbar [aria-current=page]")).toHaveAttribute("data-tab", "settings");
  for (const width of [360, 768, 1024, 1280])
    for (const id of PAGES) {
      await page.setViewportSize({ width, height: 780 });
      await page.goto(`/dashboard/${id}`);
      await expect(page.locator(`#u-${id}`)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${id} at ${width}px`).toBeLessThanOrEqual(0);
    }
});

test("step 2 (S45.2): from the menu's app, the shared parts work by keyboard", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.locator("#u-create")).toBeVisible();
  await page.goto("/dashboard/parts");
  await page.locator("#p-delete").press("Enter");
  await page.locator("#confirm-cancel").press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("#p-items li")).toHaveCount(0);
  await page.locator("#undo-btn").press("Enter");
  await expect(page.locator("#p-items li")).toHaveCount(1);
});

test("step 3 (S45.3): a set and its posts are saved and read back through the API", async ({ page }) => {
  await page.goto("/dashboard");
  const made = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const set = await send("/api/app/sets", { idea: "Teach loops", mode: "week" });
    for (const kind of ["video", "text", "image", "carousel", "pdf"]) await send("/api/app/posts", { setId: set.id, kind, platforms: ["linkedin"] });
    const { items } = await (await fetch("/api/app/posts")).json();
    return items.filter((p: { setId: string }) => p.setId === set.id).length;
  });
  expect(made).toBe(5);
});

test("step 4 (S45.4): steps save one set; refresh keeps the step; back to Share edits the same set", async ({ page }) => {
  await page.goto("/dashboard/create");
  const count = () => page.evaluate(async () => (await (await fetch("/api/app/sets")).json()).items.length);
  const before = await count();
  await page.locator("#c-idea").fill("Explain fractions");
  await page.locator("#c-next").click();
  await expect(page).toHaveURL(/step=plan/);
  await page.reload();
  await expect(page.locator("#c-plan")).toContainText("Explain fractions");
  await page.locator(".usteps li[data-step=share] button").click();
  await expect(page.locator("#c-idea")).toHaveValue("Explain fractions");
  await page.locator("#c-idea").fill("Explain decimals");
  await page.locator("#c-next").click();
  await expect(page.locator("#c-plan")).toContainText("Explain decimals");
  await page.goBack();
  await expect(page.locator("#c-idea")).toHaveValue("Explain decimals");
  await page.goForward();
  await expect(page).toHaveURL(/step=plan/);
  expect(await count()).toBe(before + 1);
  await page.locator("#sidenav a[data-page=create]").click();
  await expect(page.locator("#c-idea")).toHaveValue("");
});

test("step 5 (S45.5): settings have defaults and keep what is saved", async ({ page }) => {
  await page.goto("/dashboard");
  const got = await page.evaluate(async () => {
    await fetch("/api/app/settings", { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify({ clock: "24" }) });
    return (await (await fetch("/api/app/settings")).json()).settings;
  });
  expect([got.clock, got.plan.time]).toEqual(["24", "19:00"]);
});

test("step 6 (S45.6): the rules are served and a post that breaks one is refused", async ({ page }) => {
  await page.goto("/dashboard");
  const [platforms, status] = await page.evaluate(async () => {
    const rules = await (await fetch("/api/app/rules")).json();
    const res = await fetch("/api/app/posts", { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify({ kind: "text", platforms: ["youtube"] }) });
    return [rules.kinds.text.platforms, res.status];
  });
  expect(platforms).not.toContain("youtube");
  expect(status).toBe(400);
});

test("step 7 (S46.1): signed out, the new sign-in screen", async ({ page, context }) => {
  await context.clearCookies();
  await page.goto("/login");
  await expect(page.locator("#signin")).toContainText("For coaches and teachers.");
});

test("step 8 (S46.3, S46.4): two questions, then ideas about the topic for a first set", async ({ page }) => {
  await page.route("**/api/app/sets", (route) => (route.request().method() === "GET" ? route.fulfill({ json: { items: [] } }) : route.continue()));
  await page.goto("/dashboard/welcome");
  await page.locator("#w-topic").fill("home cooking");
  await page.locator("#w-make").click();
  await expect(page.locator("#c-starter h3")).toHaveText("Three ideas about home cooking");
  await page.locator("#c-starter button").first().click();
  await expect(page.locator("#c-idea")).toHaveValue("3 mistakes beginners make with home cooking");
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard\/create$/);
});

test("step 9 (S47.1): three choices; a calendar day shows and can be removed; a double click makes one set", async ({ page }) => {
  await page.goto("/dashboard/create?day=2026-12-25&time=19:00");
  await expect(page.locator("#c-day")).toContainText("For Fri 25 Dec, 19:00");
  await expect(page.locator("#choice-week")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#c-next")).toBeDisabled();
  const count = () => page.evaluate(async () => (await (await fetch("/api/app/sets")).json()).items.length);
  const before = await count();
  await page.locator("#c-idea").fill("Holiday practice plan");
  await page.locator("#choice-video").click();
  await page.locator("#c-next").dblclick();
  await expect(page).toHaveURL(/step=story/);
  expect(await count()).toBe(before + 1);
  await page.locator(".usteps li[data-step=share] button").click();
  await page.getByRole("button", { name: "Do not use this day" }).click();
  await expect(page.locator("#c-day")).toHaveCount(0);
});

test("step 10 (S47.4): one post picks a type and platforms; none ticked stops Continue", async ({ page }) => {
  await page.goto("/dashboard/create");
  await page.locator("#c-idea").fill("One tip");
  await page.locator("#choice-one").click();
  for (const p of ["linkedin", "instagram", "x"]) await page.locator(`#tick-${p}`).uncheck();
  await expect(page.locator("#c-one [role=alert]")).toHaveText("Pick at least one.");
  await expect(page.locator("#c-next")).toBeDisabled();
  await expect(page.locator("#tick-youtube")).toHaveCount(0);
  await page.locator("#choice-pdf").click();
  await expect(page.locator("#tick-x")).toBeChecked();
  await page.locator("#tick-instagram").uncheck();
  await page.locator("#c-next").click();
  await expect(page.locator("#c-drafts .udraft[data-kind=pdf]")).toContainText("LinkedIn");
  await expect(page.locator("#c-drafts .udraft").getByRole("checkbox", { name: "Instagram" })).not.toBeChecked();
  await expect(page.locator("#c-drafts .udraft").getByRole("tab", { name: "Instagram" })).toHaveCount(0);
});

test("step 11 (S47.2): a link alone is a source; a dead link says so; remove works", async ({ page }) => {
  await page.goto("/dashboard/create");
  await page.getByRole("button", { name: "Article link" }).click();
  await page.locator("#c-link").fill("https://nope.example.org/x");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.locator("#c-sources [role=alert]")).toContainText("We could not open this link");
  await expect(page.locator("#c-link")).toHaveValue("https://nope.example.org/x");
  await page.locator("#c-link").fill("https://example.com/tips");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.locator("#c-count")).toHaveText("1 of 3 sources added");
  await expect(page.locator("#c-next")).toBeEnabled();
  await page.locator("#c-file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Warm up first") });
  await expect(page.locator("#c-count")).toHaveText("2 of 3 sources added");
  await page.getByRole("button", { name: "Remove notes.txt" }).click();
  await expect(page.locator("#c-count")).toHaveText("1 of 3 sources added");
});

test("step 12 (S47.3): spoken words are added to the end; Cancel changes nothing; no microphone says so", async ({ page }) => {
  // A made-up microphone: a quiet tone.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      if (sessionStorage.getItem("nomic")) throw new DOMException("x", "NotAllowedError");
      const ctx = new AudioContext();
      const tone = ctx.createOscillator();
      const out = ctx.createMediaStreamDestination();
      tone.connect(out);
      tone.start();
      return out.stream;
    };
  });
  await page.goto("/dashboard/create");
  await page.locator("#c-idea").fill("My lesson.");
  await page.getByRole("button", { name: "Speak" }).click();
  await page.getByRole("button", { name: "Cancel recording" }).click();
  await expect(page.locator("#c-idea")).toHaveValue("My lesson.");
  await page.getByRole("button", { name: "Speak" }).click();
  await expect(page.locator(".uspeak")).toContainText("0:01");
  await page.getByRole("button", { name: "Done speaking" }).click();
  await expect(page.locator("#c-idea")).toHaveValue("My lesson. Warm up before you play.");
  await page.evaluate(() => sessionStorage.setItem("nomic", "1"));
  await page.getByRole("button", { name: "Speak" }).click();
  await expect(page.locator("#c-speech [role=alert]")).toContainText("We can't use your microphone");
});

test("step 13 (S47.5): the line beside Continue says what will be used; no videos left turns the video card off", async ({ page }) => {
  await page.goto("/dashboard/create");
  await expect(page.locator("#c-uses")).toHaveText("Uses nothing yet.");
  await page.locator("#c-idea").fill("Scales");
  await expect(page.locator("#c-uses")).toContainText("Uses 1 video and 4 posts.");
  await page.route("**/api/app/usage*", (route) => route.fulfill({ json: { videos: { used: 10, limit: 10 }, posts: { used: 0, limit: 30 }, renews: "2027-01-01" } }));
  await page.reload();
  await expect(page.locator("#c-novideos")).toContainText("New videos start on 1 January.");
  await expect(page.locator("#choice-video")).toBeDisabled();
  await expect(page.locator("#choice-week")).toContainText("4 posts");
});

test("step 14 (S47.6): working on it; a failure says so, keeps the idea and can be tried again", async ({ page }) => {
  await page.goto("/dashboard/create");
  await page.locator("#c-idea").fill("please fail");
  await page.locator("#c-next").click();
  await expect(page.locator("#c-working [role=alert]")).toContainText("Your idea is kept");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#c-working [role=alert]")).toContainText("Your idea is kept");
  await page.reload();
  await expect(page.locator("#c-working")).toContainText("Try again");
  await page.locator(".usteps li[data-step=share] button").click();
  await page.locator("#c-idea").fill("Scales, slowly");
  await page.locator("#c-next").click();
  await expect(page.locator("#c-plan")).toContainText("Scales, slowly");
});

test("step 15 (S47.7): Create shows where you stopped, this week and what waits", async ({ page }) => {
  // The other tests leave their own sets and posts, so this one brings its own.
  const set = { id: "s1", idea: "Scales, slowly", sources: [], mode: "week", kinds: [], points: [], stage: "plan", createdAt: "2026-12-01", job: { status: "done", step: 3, of: "", server: "" } };
  await page.route("**/api/app/sets", (route) => route.fulfill({ json: { items: [set] } }));
  await page.route("**/api/app/posts", (route) => route.fulfill({ json: { items: [] } }));
  await page.goto("/dashboard/create");
  await expect(page.locator("#c-continue")).toContainText("Scales, slowly");
  await expect(page.locator("#c-home .uweek li")).toHaveCount(7);
  await expect(page.locator("#c-home .uweek li[aria-current=date]")).toHaveCount(1);
  await expect(page.locator("#c-home")).toContainText("Nothing is waiting. Your drafts will show here.");
  await page.locator("#c-continue a").click();
  await expect(page).toHaveURL(/set=/);
});

test("step 16 (S48.1, S48.2): the plan lists what to make; the button counts the ticks", async ({ page }) => {
  await page.goto("/dashboard/create");
  await page.locator("#c-idea").fill("Teach scales");
  await page.locator("#c-next").click();
  await expect(page.locator("#c-plan h2")).toHaveText("Here is your week. Change anything.");
  await expect(page.locator("#c-make")).toHaveText("Make 5 drafts");
  await page.locator("#k-video").uncheck();
  await expect(page.locator("#c-make")).toHaveText("Make 4 drafts");
  await expect(page.locator("#c-uses")).toContainText("Uses 4 posts.");
  for (const k of ["carousel", "text", "image", "short"]) await page.locator(`#k-${k}`).uncheck();
  await expect(page.locator("#c-make")).toHaveText("Pick at least one");
  await expect(page.locator("#c-make")).toBeDisabled();
  await page.locator("#k-pdf").check();
  await page.locator("#c-make").click();
  await expect(page).toHaveURL(/step=check/);
  const pdf = page.locator("#c-drafts .udraft[data-kind=pdf]");
  await expect(pdf.getByRole("radio")).toHaveCount(3);
  await expect(pdf.getByRole("radio").first()).toBeChecked();
  await pdf.getByRole("radio").nth(1).click();
  await expect(pdf.getByRole("radio").nth(1)).toBeChecked();
  await page.reload();
  await expect(pdf.getByRole("radio").nth(1)).toBeChecked();
});

test("step 17 (S48.3): points can be edited; sources open in a new tab", async ({ page }) => {
  await page.goto("/dashboard/create");
  await page.locator("#c-idea").fill("Teach rhythm");
  await page.locator("#c-next").click();
  await page.getByRole("button", { name: "Edit points" }).click();
  await page.getByLabel("Point 1").fill("Clap the beat first");
  await page.getByRole("button", { name: "Save points" }).click();
  await page.reload();
  await expect(page.locator("#c-points li").first()).toHaveText("Clap the beat first");
  await page.getByRole("button", { name: "See 1 source" }).click();
  await expect(page.locator("#c-points a")).toHaveAttribute("target", "_blank");
  await page.getByRole("button", { name: "Hide sources" }).click();
  await expect(page.locator("#c-points a")).toHaveCount(0);
});

test("step 18 (S48.4): the story is written and checked before it is shown", async ({ page }) => {
  await page.goto("/dashboard/create");
  // The story's length follows Settings → Video (E58): say which, whatever the site's own config has.
  await page.evaluate(async () => {
    const { video } = (await (await fetch("/api/app/settings")).json()).settings;
    await fetch("/api/app/settings", { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify({ video: { ...video, seconds: 60 } }) });
  });
  await page.reload();
  await page.locator("#c-idea").fill("Teach chords");
  await page.locator("#choice-video").click();
  await page.locator("#c-next").click();
  await expect(page.locator("#c-story li")).toHaveCount(12);
  await page.getByLabel("Scene 2").fill("Hold the chord for four beats");
  await page.getByLabel("Scene 3").click();
  await page.reload();
  await expect(page.getByLabel("Scene 2")).toHaveValue("Hold the chord for four beats");
  await expect(page.getByRole("button", { name: "Leave the video out" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Yes, make the video" })).toHaveCount(2);
  await page.getByLabel(/^Length/).selectOption("45");
  await expect(page.locator("#c-story li")).toHaveCount(9);
  // S50.4: Classic Explainer unless another template is picked; the pick stays after a reload.
  await expect(page.getByLabel(/^Template/)).toHaveValue("classic-explainer");
  await page.getByLabel(/^Template/).selectOption("myth-vs-fact");
  await expect(page.getByLabel(/^Template/)).toHaveValue("myth-vs-fact");
  await page.reload();
  await expect(page.getByLabel(/^Template/)).toHaveValue("myth-vs-fact");
  await expect(page.locator("#c-story li")).toHaveCount(9);
  await page.getByLabel("Aspect ratio").selectOption("desktop");
  await expect(page.locator("#c-story")).toContainText("not a YouTube Short");
  await page.getByLabel("Aspect ratio").selectOption("reel");
  await expect(page.getByRole("radio", { name: /^Bright drawings/ })).toBeChecked();
  await page.getByRole("radio", { name: /^Night/ }).check();
  await expect(page.getByRole("radio", { name: /^Box/ })).toBeChecked();
  await page.getByRole("radio", { name: /^Karaoke/ }).check();
  await page.getByRole("button", { name: "Yes, make the video" }).first().click();
  await expect(page).toHaveURL(/step=check/);
  // Saying yes again makes nothing more.
  const videos = () => page.evaluate(async () => (await (await fetch("/api/app/usage")).json()).videos.used);
  const used = await videos();
  await page.evaluate(async () => {
    const id = new URLSearchParams(location.search).get("set");
    await fetch("/api/app/sets/video", { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify({ id }) });
  });
  expect(await videos()).toBe(used);

  // S50.1: the video's card: being made with its progress, then the video.
  let state: object = { state: "making", progress: 40, stage: "Writing the script…", minutes: 4 };
  await page.route("**/api/app/video?*", (r) => r.fulfill({ json: state }));
  await page.goto(`/dashboard/create${new URL(page.url()).search}`);
  const card = page.locator("#c-drafts .umaking");
  await expect(card).toContainText("Your video is being made");
  await expect(card).toContainText("About 4 minutes left.");
  // S25.4: cancelling asks first.
  await card.getByRole("button", { name: "Cancel video" }).click();
  await card.getByRole("button", { name: "Keep making it" }).click();
  await expect(card.getByRole("button", { name: "Cancel video" })).toBeVisible();
  // S50.6: three covers and the AI label, on by default.
  await expect(page.locator("#c-drafts")).toContainText("cover and AI label are ready.");
  await page.getByRole("button", { name: "Details for YouTube: Change" }).click();
  await expect(page.locator("#c-drafts .ucover img")).toHaveCount(3);
  const label = page.getByRole("checkbox", { name: /^Show the made with AI label/ });
  await expect(label).toBeChecked();
  await label.click();
  await expect(label).not.toBeChecked();
  // S50.5: a stopped video says so, with both ways on.
  state = { state: "stopped", progress: 0, stage: null };
  await expect(page.locator("#c-drafts [role=alert]")).toContainText("did not use up a video", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change the story" })).toBeVisible();
  state = { state: "making", progress: 40, stage: null };
  await page.goto(`/dashboard/create${new URL(page.url()).search}`);
  state = { state: "ready", progress: 100, stage: null, mp4: "video/out/x.mp4" };
  await expect(page.locator("#c-drafts video")).toHaveAttribute("src", /\/media\?p=/, { timeout: 15_000 });
  // S25.4: on another screen, a notice links to the video; once closed it stays closed.
  await page.route("**/api/app/notices", (r) => r.fulfill({ json: { items: [{ id: "p1", setId: "s1", title: "Loops", ready: true }] } }));
  await page.goto("/dashboard/posts");
  await expect(page.locator("#unotices")).toContainText("Your video is ready: Loops");
  await expect(page.locator("#unotices a")).toHaveAttribute("href", /set=s1&step=check/);
  await page.locator("#unotices").getByRole("button", { name: "Close" }).click();
  await page.reload();
  await expect(page.locator("#unotices p")).toHaveCount(0);
});

test("step 19 (S49.3): a photo post has its picture; a new one and the user's own photo both work", async ({ page }) => {
  await page.goto("/dashboard/create");
  await page.locator("#c-idea").fill("One habit");
  await page.locator("#choice-one").click();
  await page.locator("#choice-image").click();
  await page.locator("#c-next").click();
  const img = page.locator("#c-drafts .upreview img");
  await expect(img).toHaveJSProperty("naturalWidth", 1);
  const first = await img.getAttribute("src");
  await page.getByRole("button", { name: "New picture" }).click();
  await expect(img).not.toHaveAttribute("src", first!);
  await page.getByLabel("Use my own photo").setInputFiles({ name: "x.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
  await expect(page.locator("#c-drafts [role=alert]")).toHaveText("Use a JPEG or PNG photo");
  await page.getByLabel("Use my own photo").setInputFiles({ name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
  await expect(page.locator("#c-drafts [role=alert]")).toHaveCount(0);
});

test("step 20 (S49.4, S49.5): a PDF guide has 5 pages, a real PDF and the fitting notes; a page can be changed", async ({ page }) => {
  await page.goto("/dashboard/create");
  await page.locator("#c-idea").fill("A checklist");
  await page.locator("#choice-one").click();
  await page.locator("#choice-pdf").click();
  await page.locator("#c-next").click();
  await expect(page.locator(".upreview")).toContainText("1 of 5");
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.locator(".upreview img")).toHaveAttribute("src", /page=1&/);
  await page.getByRole("tab", { name: "X" }).click();
  await expect(page.locator(".upreview")).toContainText("1 of 4");
  await expect(page.locator(".upreview")).toContainText("X allows 4 pictures");
  await page.getByRole("tab", { name: "LinkedIn" }).click();
  await page.getByRole("button", { name: "Next page" }).click();
  const href = await page.getByRole("link", { name: "Open the PDF" }).getAttribute("href");
  const pdf = await page.request.get(href!);
  expect((await pdf.body()).subarray(0, 8).toString()).toBe("%PDF-1.4");
  await page.getByRole("button", { name: "Edit pages" }).click();
  await page.getByLabel("Page 2 title").fill("Tune first");
  await page.getByRole("button", { name: "Save pages" }).click();
  await expect(page.locator(".upreview img")).toHaveAttribute("alt", "Page 2: Tune first");
});

test("step 21 (S51.1): the check screen lists the drafts and opens one at a time", async ({ page }) => {
  await page.goto("/dashboard/create");
  await page.locator("#c-idea").fill("Two drafts");
  await page.locator("#c-next").click();
  for (const k of ["video", "image", "short"]) await page.locator(`#k-${k}`).uncheck();
  await page.locator("#c-make").click();
  await expect(page.getByRole("heading", { name: "Check your drafts" })).toBeVisible();
  await expect(page.locator("#c-drafts")).toContainText("0 of 2 approved");
  const list = page.locator("#c-drafts .udraftlist button");
  await expect(list).toHaveCount(2);
  await expect(page.locator("#c-drafts .udraft:visible")).toHaveCount(1);
  await list.nth(1).click();
  await expect(list.nth(1)).toHaveAttribute("aria-current", "true");
  await expect(page.locator("#c-drafts .udraft:visible")).toHaveCount(1);
  // S51.3: each platform has its own words; X is counted; "everywhere" can be taken back.
  const draft = page.locator("#c-drafts .udraft:visible");
  // S51.7: ask for a change in words, and take it back.
  await page.getByRole("button", { name: "Chat to change" }).click();
  await page.getByLabel("What to change").fill("Make the title shorter");
  await page.getByLabel("What to change").press("Enter");
  await expect(page.locator(".uchat")).toContainText("Done. The title is shorter.");
  await expect(draft.getByRole("textbox", { name: /^Or write your own/ })).toHaveValue("Shorter title");
  await page.getByRole("button", { name: "Undo the change" }).click();
  await expect(draft.getByRole("textbox", { name: /^Or write your own/ })).toHaveValue("");
  await page.getByRole("button", { name: "Close chat" }).click();
  // S51.6: write again and take it back; remove and take it back; approve one, then the rest.
  const textBox = draft.getByLabel("Text for LinkedIn");
  const written = await textBox.inputValue();
  await page.getByRole("button", { name: "Write again" }).click();
  await expect(page.getByText("We wrote it again.")).toBeVisible();
  await expect(textBox).not.toHaveValue(written);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(textBox).toHaveValue(written);
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.locator("#c-drafts .udraft")).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#c-drafts .udraft")).toHaveCount(2);
  await page.getByRole("button", { name: "Approve all 2" }).click();
  await expect(page.locator("#c-drafts")).toContainText("2 of 2 approved");
  await expect(page.getByRole("button", { name: "Pick time for 2 posts" })).toBeVisible();
  await page.getByRole("button", { name: "Approved ✓" }).click();
  await expect(page.locator("#c-drafts")).toContainText("1 of 2 approved");
  await page.getByRole("button", { name: "Approve and pick time" }).click();
  await expect(page).not.toHaveURL(/step=check/);
  await page.goBack();
  await expect(page.locator("#c-drafts")).toContainText("2 of 2 approved");
  // S51.4: my own title, and where it goes.
  await draft.getByLabel(/^Or write your own/).fill("My own title");
  await draft.getByLabel(/^Or write your own/).blur();
  await expect(draft.locator(".upost")).toBeVisible();
  for (const name of ["LinkedIn", "Instagram", "X"]) await draft.getByRole("checkbox", { name }).click();
  await expect(draft).toContainText("Pick at least one to approve.");
  for (const name of ["LinkedIn", "Instagram", "X"]) await draft.getByRole("checkbox", { name }).click();
  await expect(draft.getByRole("tab", { name: "X" })).toBeVisible();
  await draft.getByRole("tab", { name: "X" }).click();
  await draft.getByLabel("Text for X").fill("x".repeat(300));
  await expect(draft).toContainText("Too long for X. Please make it shorter.");
  await draft.getByLabel("Text for X").fill("Short words");
  await draft.getByLabel("Text for X").blur();
  await draft.getByRole("tab", { name: "LinkedIn" }).click();
  await expect(draft.getByLabel("Text for LinkedIn")).not.toHaveValue("Short words");
  const before = await draft.getByLabel("Text for LinkedIn").inputValue();
  await draft.getByRole("button", { name: "Use this text everywhere" }).click();
  await expect(draft).toContainText("Every platform now has this text.");
  await draft.getByRole("button", { name: "Undo" }).click();
  await draft.getByRole("tab", { name: "X" }).click();
  await expect(draft.getByLabel("Text for X")).toHaveValue("Short words");
  await expect(draft.getByLabel("Text for X")).not.toHaveValue(before);
});

test("step 22 (S51.8): my own words go out exactly as typed", async ({ page }) => {
  await page.goto("/dashboard/create");
  const words = "  My lesson today:\nslow is fast.  ";
  await page.locator("#c-idea").fill(words);
  await page.locator("#c-write").click();
  await expect(page.locator("#c-own h2")).toHaveText("Write your post");
  const box = page.getByLabel("Your post");
  await expect(box).toHaveValue(words.trim());
  await expect(page.getByRole("checkbox", { name: "LinkedIn" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Instagram" })).not.toBeChecked();
  await expect(page.getByRole("radio", { name: "No title, only my words" })).toBeChecked();
  await box.fill("y".repeat(281));
  await expect(page.getByRole("button", { name: "Pick time" })).toBeDisabled();
  await box.fill(words);
  await page.getByRole("button", { name: "Pick time" }).click();
  await expect(page).toHaveURL(/step=time/);
  const text = await page.evaluate(async () => {
    const id = new URLSearchParams(location.search).get("set");
    const all = (await (await fetch("/api/app/posts")).json()).items;
    return all.find((p: { setId: string }) => p.setId === id).text.linkedin;
  });
  expect(text).toBe(words);
});

test("step 23 (S52.1): four accounts; Connect asks first; a cancelled sign-in says so calmly", async ({ page }) => {
  await page.goto("/dashboard/accounts");
  await expect(page.locator("#u-accounts .uaccounts li")).toHaveCount(4);
  await expect(page.locator("li[data-platform=linkedin]")).toContainText("Coming soon");
  const row = (platform: string, state: string) => ({ platform, state, account: null, note: null });
  await page.route("**/api/app/accounts", (r) => r.fulfill({ json: { accounts: [row("youtube", "off"), row("instagram", "soon"), row("linkedin", "soon"), row("x", "soon")] } }));
  await page.goto("/dashboard/accounts?notconnected=youtube");
  await expect(page.getByText("YouTube was not connected. Nothing changed. You can try again.")).toBeVisible();
  await page.locator("li[data-platform=youtube]").getByRole("button", { name: "Connect" }).click();
  await expect(page.getByRole("dialog")).toContainText("We never see your password");
  await expect(page.getByRole("button", { name: "Continue to YouTube" })).toBeVisible();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.unroute("**/api/app/accounts");
  await page.route("**/api/app/accounts", (r) => r.fulfill({ json: { accounts: [{ ...row("instagram", "connected"), account: "@teach", waiting: 2 }] } }));
  await page.reload();
  await page.locator("li[data-platform=instagram] summary").click();
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByRole("dialog")).toContainText("2 posts for it will move to Drafts");
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("step 24 (S53.1): 5 posts get the free days; saved times keep their zone", async ({ page }) => {
  await page.goto("/dashboard");
  const got = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const set = await send("/api/app/sets", { idea: "Times", mode: "week" });
    const ids: string[] = [];
    for (let n = 0; n < 5; n++) ids.push((await send("/api/app/posts", { setId: set.id, kind: "text", platforms: ["linkedin"] })).id);
    const first = await send("/api/app/plan?tz=Asia%2FKolkata", { way: "daily", ids });
    const again = await send("/api/app/plan?tz=Asia%2FKolkata", { way: "daily", ids });
    return { first, again };
  });
  expect(got.again).toEqual(got.first);
  const days = got.first.items.map((i: { day: string }) => i.day);
  expect(new Set(days).size).toBe(5);
  expect([...days].sort()).toEqual(days);
});

test("step 25 (S53.2): 2 approved posts get one a day; a past time is refused; back and again", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=linkedin`);
  await page.goto("/dashboard");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const set = await send("/api/app/sets", { idea: "Time screen", mode: "one", kinds: ["text"], platforms: ["linkedin"] });
    for (const title of ["First", "Second"]) {
      const p = await send("/api/app/posts", { setId: set.id, kind: "text", platforms: ["linkedin"], title, text: { linkedin: "Hi" } });
      await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
    }
    await send("/api/app/posts", { setId: set.id, kind: "text", platforms: ["linkedin"], title: "Third" });
    return set.id as string;
  });
  // A "one post" set needs its plan job done before later steps show.
  await page.route("**/api/app/sets/one*", async (r) => {
    const answer = await r.fetch();
    await r.fulfill({ json: { ...(await answer.json()), job: { status: "done" }, draftsJob: { status: "done" } } });
  });
  await page.goto(`/dashboard/create?set=${id}&step=time`);
  await expect(page.locator("#c-time h2")).toHaveText("When should they go out?");
  await expect(page.locator("#t-list li")).toHaveCount(2);
  await expect(page.locator("#c-time")).toContainText("1 draft is not approved yet.");
  await page.locator("#t-posting").selectOption("weekly");
  await expect(page.locator("#choice-daily")).toContainText("Spread out");
  const first = page.locator("#t-list li").first();
  await first.getByRole("button", { name: "Change" }).click();
  await first.getByLabel("Day").fill("2020-01-01");
  await page.getByRole("button", { name: "Schedule 2 posts" }).click();
  await expect(page.locator("#c-time [role=alert]")).toHaveText("Pick a time that is still ahead");
  await page.getByRole("button", { name: "Back to drafts" }).click();
  await page.goBack();
  await page.getByRole("button", { name: "Schedule 2 posts" }).click();
  await expect(page).toHaveURL(/step=done/);
  const states = await page.evaluate(async (set) => (await (await fetch("/api/app/posts")).json()).items.filter((p: { setId: string }) => p.setId === set).map((p: { status: string }) => p.status).sort(), id);
  expect(states).toEqual(["draft", "scheduled", "scheduled"]);
});

test("step 26 (S53.3): all in one day: change a time, add an approved draft, check another, make new", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=linkedin`);
  await page.goto("/dashboard");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    // Only this step's drafts wait.
    for (const p of (await (await fetch("/api/app/posts")).json()).items) if (p.status === "draft") await send("/api/app/posts/delete", { id: p.id });
    const make = async (idea: string, titles: string[], approved: boolean) => {
      const set = await send("/api/app/sets", { idea, mode: "one", kinds: ["text"], platforms: ["linkedin"] });
      for (const title of titles) {
        const p = await send("/api/app/posts", { setId: set.id, kind: "text", platforms: ["linkedin"], title, text: { linkedin: "Hi" } });
        if (approved) await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
      }
      return set.id as string;
    };
    await make("Other approved", ["Waiting approved"], true);
    await make("Other to check", ["Waiting check"], false);
    return make("One day", ["Alpha", "Beta"], true);
  });
  await page.route("**/api/app/sets/one*", async (r) => {
    const answer = await r.fetch();
    await r.fulfill({ json: { ...(await answer.json()), job: { status: "done" }, draftsJob: { status: "done" } } });
  });
  await page.goto(`/dashboard/create?set=${id}&step=time`);
  await page.locator("#choice-day").click();
  await page.locator("#t-day").fill("2030-05-03");
  await expect(page.locator("#c-time h3")).toHaveText("Fri 3 May, 2 posts");
  const alpha = page.locator("#t-list li", { hasText: "Alpha" });
  await alpha.getByRole("button").click();
  await page.getByLabel("Time for Alpha").fill("21:00");
  await alpha.getByRole("button", { name: "OK" }).click();
  await expect(alpha).toContainText("21:00");
  await page.locator("#t-add").click();
  await page.locator("#t-waiting li", { hasText: "Waiting approved" }).getByRole("button", { name: "Add" }).click();
  await expect(page.locator("#t-list li")).toHaveCount(3);
  await page.locator("#t-add").click();
  await page.locator("#t-waiting li", { hasText: "Waiting check" }).getByRole("button", { name: "Check it" }).click();
  await expect(page.locator("#c-after")).toHaveText("3 posts scheduled for Fri 3 May. Now check this one.");
  await page.getByRole("button", { name: "Approve and pick time" }).click();
  await expect(page.locator("#t-list li", { hasText: "Already planned" })).toHaveCount(3);
  await page.locator("#t-add").click();
  await page.getByRole("button", { name: "Make a new post" }).click();
  await expect(page.locator("#c-after")).toContainText("scheduled for Fri 3 May. Now make one more.");
  await expect(page.locator("#c-day")).toContainText("Fri 3 May");
});

test("step 27 (S53.4): one post: now; close times; one account missing, all missing, connect and return", async ({ page, request }) => {
  await page.clock.setFixedTime("2026-12-04T04:00:00Z");
  await request.post(`${API}/__e2e/connected?list=`);
  await page.goto("/dashboard");
  const make = (idea: string, titles: string[], platforms: string[]) =>
    page.evaluate(
      async ([idea, titles, platforms]) => {
        const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
        for (const p of (await (await fetch("/api/app/posts")).json()).items) if (p.status === "draft") await send("/api/app/posts/delete", { id: p.id });
        const set = await send("/api/app/sets", { idea, mode: "one", kinds: ["text"], platforms: ["linkedin"] });
        for (const title of titles) {
          const p = await send("/api/app/posts", { setId: set.id, kind: "text", platforms, title, text: Object.fromEntries((platforms as string[]).map((k) => [k, "Hi"])) });
          await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
        }
        return set.id as string;
      },
      [idea, titles, platforms] as const,
    );
  await page.route("**/api/app/sets/one*", async (r) => {
    const answer = await r.fetch();
    await r.fulfill({ json: { ...(await answer.json()), job: { status: "done" }, draftsJob: { status: "done" } } });
  });
  const one = await make("Just one", ["Solo"], ["x", "linkedin"]);
  await page.goto(`/dashboard/create?set=${one}&step=time`);
  await expect(page.locator("#t-blocked")).toContainText("X, LinkedIn are not connected, so this post cannot go out yet.");
  await expect(page.getByRole("button", { name: "Connect an account to schedule" })).toBeVisible();
  await request.post(`${API}/__e2e/connected?list=linkedin`);
  await page.goto(`/dashboard/create?set=${one}&step=time&connected=linkedin`);
  await expect(page.locator("[data-missing=x]")).toContainText("X is not connected. 1 post goes out on the other platforms only, until you connect it.");
  await expect(page.getByRole("link", { name: "Connect X" })).toHaveAttribute("href", /accounts\?from=/);
  await expect(page.locator("#choice-daily")).toContainText("Next free day");
  await page.locator("#choice-pick").click();
  await expect(page.locator("#t-list input[type=time]")).toHaveCount(2);
  await page.locator("#choice-now").click();
  await page.getByRole("button", { name: "Post 1 now" }).click();
  await expect(page).toHaveURL(/step=done/);
  await expect(page.locator("#c-done h2")).toHaveText("1 post on the way");
  const two = await make("Two close", ["One", "Two"], ["linkedin"]);
  await page.goto(`/dashboard/create?set=${two}&step=time`);
  await page.locator("#choice-day").click();
  await page.locator("#t-day").fill("2030-06-07");
  for (const [name, at] of [["One", "10:00"], ["Two", "11:00"]] as const) {
    const row = page.locator("#t-list li", { hasText: name });
    await row.getByRole("button").click();
    await page.getByLabel(`Time for ${name}`).fill(at);
    await row.getByRole("button", { name: "OK" }).click();
  }
  await expect(page.locator(".unote")).toContainText("LinkedIn gets 2 posts less than 3 hours apart");
  await expect(page.getByRole("button", { name: "Schedule 2 posts" })).toBeEnabled();
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 28 (S53.5): all scheduled and some left; connect and return; change; refresh; now", async ({ page, request }) => {
  await page.clock.setFixedTime("2026-12-04T04:00:00Z"); // the fixture's own now
  await request.post(`${API}/__e2e/connected?list=linkedin`);
  await page.goto("/dashboard");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    for (const p of (await (await fetch("/api/app/posts")).json()).items) if (p.status === "draft") await send("/api/app/posts/delete", { id: p.id });
    const set = await send("/api/app/sets", { idea: "Done screen", mode: "one", kinds: ["text"], platforms: ["linkedin"] });
    for (const [title, platform] of [["Goes", "linkedin"], ["Stays", "x"]] as const) {
      const p = await send("/api/app/posts", { setId: set.id, kind: "text", platforms: [platform], title, text: { [platform]: "Hi" } });
      await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
    }
    return set.id as string;
  });
  await page.route("**/api/app/sets/one*", async (r) => {
    const answer = await r.fetch();
    await r.fulfill({ json: { ...(await answer.json()), job: { status: "done" }, draftsJob: { status: "done" } } });
  });
  await page.goto(`/dashboard/create?set=${id}&step=time`);
  await page.getByRole("button", { name: "Schedule 1 post" }).click();
  await expect(page.locator("#c-done h2")).toHaveText("1 post scheduled");
  await expect(page.locator("#c-done")).toContainText("1 post still needs you. See it below.");
  await expect(page.getByRole("link", { name: "Connect X" })).toBeVisible();
  await page.locator("#d-list li", { hasText: "Goes" }).getByRole("button", { name: "Change" }).click();
  await page.locator("#d-list input[name=day]").fill("2030-02-01");
  await page.locator("#d-list").getByRole("button", { name: "OK" }).click();
  await expect(page.locator("#d-list li", { hasText: "Goes" })).toContainText("Fri 1 Feb");
  await page.reload();
  await expect(page.locator("#c-done h2")).toHaveText("1 post scheduled");
  await request.post(`${API}/__e2e/connected?list=linkedin,x`);
  await page.goto(`${page.url()}&connected=x`);
  await expect(page.locator("#c-done")).toContainText("X is connected, and the post is scheduled.");
  await expect(page.locator("#c-done h2")).toHaveText("2 posts scheduled");
  await page.reload();
  await expect(page.locator("#c-done h2")).toHaveText("2 posts scheduled");
  await expect(page.getByRole("link", { name: "Make something new" })).toBeVisible();
  await page.getByRole("link", { name: "Open calendar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/calendar/);
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 29 (S52.7): platforms not open yet: set reminders, copy, download, mark as posted", async ({ page, request, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.clock.setFixedTime("2026-12-04T04:00:00Z");
  await request.post(`${API}/__e2e/connected?list=&rest=soon`);
  await page.goto("/dashboard");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    for (const p of (await (await fetch("/api/app/posts")).json()).items) if (p.status === "draft") await send("/api/app/posts/delete", { id: p.id });
    const set = await send("/api/app/sets", { idea: "By hand", mode: "one", kinds: ["image"], platforms: ["linkedin"] });
    const p = await send("/api/app/posts", { setId: set.id, kind: "image", platforms: ["linkedin"], title: "Hand post", text: { linkedin: "Copy me" } });
    await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
    return set.id as string;
  });
  await page.route("**/api/app/sets/one*", async (r) => {
    const answer = await r.fetch();
    await r.fulfill({ json: { ...(await answer.json()), job: { status: "done" }, draftsJob: { status: "done" } } });
  });
  await page.goto(`/dashboard/create?set=${id}&step=time`);
  await expect(page.locator("#c-time")).toContainText("Posting for you opens when each platform approves our app.");
  await page.getByRole("button", { name: "Set reminders for 1 post" }).click();
  await expect(page.locator("#c-done h2")).toHaveText("1 post ready, reminders set");
  await expect(page.locator("#d-list")).toContainText("Reminder set");
  await expect(page.locator("#c-done")).not.toContainText("Scheduled");
  await page.getByRole("button", { name: "Copy text" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Hand post\nCopy me");
  await expect(page.getByRole("link", { name: "Download" })).toHaveAttribute("href", /api\/app\/card/);
  await page.getByRole("button", { name: "Mark as posted" }).click();
  await expect(page.locator("#d-list")).toContainText("Posted");
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 30 (S54.1): a scheduled post goes out once at its time", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=linkedin`);
  await page.goto("/dashboard");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const p = await send("/api/app/posts", { kind: "text", platforms: ["linkedin"], title: "Engine", text: { linkedin: "Hi" } });
    const ok = await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
    await send("/api/app/schedule?tz=UTC", { items: [{ id: ok.id, version: ok.version, day: "2031-01-01", times: { linkedin: "10:00" } }] });
    return p.id as string;
  });
  const state = () => page.evaluate(async (id) => (await (await fetch(`/api/app/posts/one?id=${id}`)).json()).status as string, id);
  const run = async (at: string) => Number(await (await request.post(`${API}/__e2e/post-due?at=${at}`)).text());
  const before = await run("2031-01-01T09:59:00Z");
  expect(await state()).toBe("scheduled");
  expect(await run("2031-01-01T10:01:00Z")).toBe(before + 1);
  expect(await run("2031-01-01T10:02:00Z")).toBe(before + 1);
  expect(await state()).toBe("posted");
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 31 (S54.2): a YouTube video is posted once and keeps its link", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=youtube`);
  await page.goto("/dashboard");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const p = await send("/api/app/posts", { kind: "video", platforms: ["youtube"], title: "Video out", media: ["a.mp4"] });
    const ok = await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
    await send("/api/app/schedule?tz=UTC", { items: [{ id: ok.id, version: ok.version, day: "2031-02-01", times: { youtube: "10:00" } }] });
    return p.id as string;
  });
  await request.post(`${API}/__e2e/post-due?at=2031-02-01T10:01:00Z`);
  const post = await page.evaluate(async (id) => (await (await fetch(`/api/app/posts/one?id=${id}`)).json()), id);
  expect([post.status, post.deliveries[0].url]).toEqual(["posted", `https://example.com/posted/${id}`]);
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 32 (S54.3): an Instagram photo is posted once; a made-up media link shows nothing", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=instagram`);
  await page.goto("/dashboard");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const p = await send("/api/app/posts", { kind: "image", platforms: ["instagram"], title: "Photo out", text: { instagram: "Hi" } });
    const ok = await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
    await send("/api/app/schedule?tz=UTC", { items: [{ id: ok.id, version: ok.version, day: "2031-03-01", times: { instagram: "10:00" } }] });
    return p.id as string;
  });
  await request.post(`${API}/__e2e/post-due?at=2031-03-01T10:01:00Z`);
  const post = await page.evaluate(async (id) => (await (await fetch(`/api/app/posts/one?id=${id}`)).json()), id);
  expect(post.status).toBe("posted");
  expect((await request.get(`${API}/api/app/media?t=made.up`)).status()).toBe(404);
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 33 (S54.4): a LinkedIn text post is posted once", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=linkedin`);
  await page.goto("/dashboard");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const p = await send("/api/app/posts", { kind: "text", platforms: ["linkedin"], title: "Text out", text: { linkedin: "Hi" } });
    const ok = await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
    await send("/api/app/schedule?tz=UTC", { items: [{ id: ok.id, version: ok.version, day: "2031-04-01", times: { linkedin: "10:00" } }] });
    return p.id as string;
  });
  await request.post(`${API}/__e2e/post-due?at=2031-04-01T10:01:00Z`);
  const status = await page.evaluate(async (id) => (await (await fetch(`/api/app/posts/one?id=${id}`)).json()).status, id);
  expect(status).toBe("posted");
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 34 (S54.5): an X post is posted once", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=x`);
  await page.goto("/dashboard");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const p = await send("/api/app/posts", { kind: "text", platforms: ["x"], title: "X out", text: { x: "Hi" } });
    const ok = await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
    await send("/api/app/schedule?tz=UTC", { items: [{ id: ok.id, version: ok.version, day: "2031-05-01", times: { x: "10:00" } }] });
    return p.id as string;
  });
  await request.post(`${API}/__e2e/post-due?at=2031-05-01T10:01:00Z`);
  const status = await page.evaluate(async (id) => (await (await fetch(`/api/app/posts/one?id=${id}`)).json()).status, id);
  expect(status).toBe("posted");
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 35 (S54.6): a failed post says why and goes again only where it failed", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=linkedin,x`);
  await page.goto("/dashboard");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const p = await send("/api/app/posts", { kind: "text", platforms: ["linkedin"], title: "Missed one", text: { linkedin: "Hi" } });
    const ok = await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
    await send("/api/app/schedule?tz=UTC", { items: [{ id: ok.id, version: ok.version, day: "2031-06-01", times: { linkedin: "10:00" } }] });
    return p.id as string;
  });
  // Two hours late: it is not sent without asking.
  await request.post(`${API}/__e2e/post-due?at=2031-06-01T12:00:00Z`);
  await page.goto("/dashboard");
  const home = page.locator("#c-home");
  await expect(home).toContainText("We missed its time.");
  await expect(home.getByRole("button", { name: "Try again" }).first()).toBeVisible();
  const status = await page.evaluate(async (id) => {
    const p = await (await fetch(`/api/app/posts/one?id=${id}`)).json();
    return (await (await fetch("/api/app/posts/retry", { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify({ id, version: p.version }) })).json()).status;
  }, id);
  expect(status).toBe("scheduled");
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 36 (S54.7): email choices are saved, weekly is on and posted is off", async ({ page }) => {
  await page.goto("/dashboard");
  const alerts = await page.evaluate(async () => (await (await fetch("/api/app/settings")).json()).settings.alerts);
  expect([alerts.ready, alerts.weekly, alerts.posted]).toEqual([true, true, false]);
});

test("step 37 (S55.1): the Posts list: tabs, search, pages", async ({ page }) => {
  await page.goto("/dashboard/posts");
  const posts = page.locator("#u-posts");
  await expect(posts).toContainText(/Showing 1 to 8 of \d+ posts/);
  await posts.getByRole("link", { name: "Posted", exact: true }).click();
  await expect(page).toHaveURL(/tab=posted/);
  await expect(posts.getByRole("link", { name: "Posted", exact: true })).toHaveAttribute("aria-current", "page");
  for (const name of ["Drafts", "Scheduled", "Failed", "All"]) await posts.getByRole("link", { name, exact: true }).click();
  await posts.getByRole("searchbox").fill("Video out");
  await posts.getByRole("searchbox").press("Enter");
  await expect(posts).toContainText("Showing 1 to 1 of 1 posts");
  await page.goBack();
  await expect(posts).toContainText(/Showing 1 to 8/);
  await page.goto("/dashboard/posts?q=nothing-like-this");
  await expect(posts).toContainText("Nothing found here.");
  await posts.getByRole("link", { name: "Show all posts" }).click();
  // A page past the end (the last post was deleted) shows the last page.
  await page.goto("/dashboard/posts?page=99");
  await expect(posts).toContainText(/Showing \d+ to (\d+) of \1 posts/);
});

test("step 38 (S55.2): a scheduled post: change its time, edit it, move it to drafts, delete it", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=x`);
  await page.goto("/dashboard/posts");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const p = await send("/api/app/posts", { kind: "text", platforms: ["x"], title: "Move me", text: { x: "Hi" } });
    const ok = await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
    await send("/api/app/schedule?tz=UTC", { items: [{ id: ok.id, version: ok.version, day: "2032-01-05", times: { x: "10:00" } }] });
    return p.id as string;
  });
  await page.goto(`/dashboard/posts?post=${id}`);
  const one = page.locator("#u-post");
  await expect(one).toContainText("Goes out Mon 5 Jan");
  await one.getByRole("button", { name: "Change time" }).click();
  await one.getByLabel("Day").fill("2032-01-06");
  await one.getByRole("button", { name: "Save time" }).click();
  await expect(one).toContainText("New time saved");
  await expect(one).toContainText("Goes out Tue 6 Jan");
  await one.getByRole("button", { name: "Edit post" }).click();
  await expect(one).toContainText("It keeps its time");
  await one.getByRole("button", { name: "Save changes" }).click();
  await expect(one).toContainText("Changes saved.");
  await one.getByRole("button", { name: "Move to drafts" }).click();
  await expect(one).toContainText("It will not go out.");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(one).toContainText("Goes out Tue 6 Jan");
  await one.getByRole("button", { name: "Delete", exact: true }).click();
  await one.getByRole("button", { name: "Delete post" }).click();
  await expect(page.locator("#u-posts")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(one).toContainText("Goes out Tue 6 Jan");
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 39 (S55.3): a posted post: links, numbers, make more, delete", async ({ page }) => {
  await page.goto("/dashboard/posts?tab=posted&q=Video%20out");
  await page.locator("#p-list").getByRole("link", { name: "Open Video out" }).click();
  const one = page.locator("#u-post");
  await expect(one).toContainText("Posted");
  await expect(one).toContainText("Numbers show here when the platform has them.");
  // The fake platform's address is not YouTube's, so no link is shown.
  await expect(one.getByRole("link", { name: /See on/ })).toHaveCount(0);
  await page.route("**/api/app/posts/one?*", async (route) => {
    const post = await (await route.fetch()).json();
    post.deliveries = [{ platform: "youtube", state: "posted", url: "https://youtu.be/abc", views: 1200, likes: 30, comments: 2 }];
    await route.fulfill({ json: post });
  });
  await page.reload();
  await expect(one.getByRole("link", { name: "See on YouTube" })).toHaveAttribute("href", "https://youtu.be/abc");
  await expect(one).toContainText("Views 1,200 · Likes 30 · Comments 2");
  await one.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(one).toContainText("We remove it from this list. It stays on YouTube.");
  await one.getByRole("button", { name: "Keep it" }).click();
  await one.getByRole("link", { name: "Make more like this" }).click();
  await expect(page.locator("#c-idea")).toHaveValue("More like Video out");
});

test("step 40 (S55.4): fix a failed post: sign in again, post it now, once", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=linkedin,instagram`);
  await page.goto("/dashboard/posts");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const p = await send("/api/app/posts", { kind: "text", platforms: ["linkedin"], title: "Fix me", text: { linkedin: "Hi" } });
    const ok = await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
    await send("/api/app/schedule?tz=UTC", { items: [{ id: ok.id, version: ok.version, day: "2033-01-01", times: { linkedin: "10:00" } }] });
    return p.id as string;
  });
  // Two hours late: it fails.
  await request.post(`${API}/__e2e/post-due?at=2033-01-01T12:00:00Z`);
  await page.goto(`/dashboard/posts?post=${id}`);
  const one = page.locator("#u-post");
  await expect(one.getByRole("heading", { name: "Failed on LinkedIn" })).toBeVisible();
  await expect(one).toContainText("It goes out once, right away.");
  const badge = page.locator("#sidenav .ubadge");
  const before = Number(await badge.textContent());
  await one.getByRole("button", { name: "Post it now" }).dblclick();
  await expect(one).toContainText("It goes out within a minute.");
  if (before > 1) await expect(badge).toHaveText(String(before - 1));
  else await expect(badge).toHaveCount(0);
  await request.post(`${API}/__e2e/post-due?at=2026-12-04T04:01:00Z`);
  await expect(one).toContainText("Posted to LinkedIn.", { timeout: 15_000 });
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 41 (S56.1): the week: arrows, Today, a post on its day", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=x`);
  await page.goto("/dashboard/calendar?day=2032-01-06");
  const cal = page.locator("#u-calendar");
  await expect(cal.getByRole("heading", { level: 1 })).toHaveText("5 to 11 January");
  await expect(cal.locator('[data-day="2032-01-06"]')).toContainText("Move me");
  await expect(cal.locator('[data-day="2032-01-06"]')).toContainText("Failed"); // step 40 ran the engine past its time
  await cal.getByRole("link", { name: "Next week" }).click();
  await expect(cal.getByRole("heading", { level: 1 })).toHaveText("12 to 18 January");
  await cal.getByRole("link", { name: "Previous week" }).click();
  await cal.getByRole("link", { name: "Today" }).click();
  await expect(cal.locator('[aria-current="date"]')).toHaveCount(1);
  await page.goto("/dashboard/calendar?day=2020-01-01");
  await expect(cal).toContainText("This week is over.");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(cal.locator(".ucal > li")).toHaveCount(7);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 42 (S56.2): the month: change month, open a day, phone", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=x`);
  await page.goto("/dashboard/calendar?day=2032-01-06");
  const cal = page.locator("#u-calendar");
  await cal.getByRole("link", { name: "Month", exact: true }).click();
  await expect(cal.getByRole("heading", { level: 1 })).toHaveText("January 2032");
  await expect(cal.locator('[data-day="2032-01-06"]')).toContainText("Failed: Move me");
  await expect(cal.getByRole("list", { name: "Colour key" })).toContainText("Needs you");
  await cal.getByRole("link", { name: "Next month" }).click();
  await expect(cal.getByRole("heading", { level: 1 })).toHaveText("February 2032");
  await cal.getByRole("link", { name: "Previous month" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(cal.locator('[data-day="2032-01-06"] .ucount')).toHaveText("1 !");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // A day with posts opens its list; an empty one its week.
  await cal.locator('[data-day="2032-01-07"] a').click();
  await expect(cal.getByRole("heading", { level: 1 })).toHaveText("5 to 11 January");
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 43 (S56.3): drag to a new day, undo, past day, fill a day", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=x`);
  await page.goto("/dashboard/calendar");
  const id = await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const p = await send("/api/app/posts", { kind: "text", platforms: ["x"], title: "Drag me", text: { x: "Hi" } });
    const ok = await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
    await send("/api/app/schedule?tz=UTC", { items: [{ id: ok.id, version: ok.version, day: "2034-03-07", times: { x: "10:00" } }] });
    return p.id as string;
  });
  await page.goto("/dashboard/calendar?day=2034-03-07");
  const cal = page.locator("#u-calendar");
  const day = (d: string) => cal.locator(`[data-day="${d}"]`);
  await day("2034-03-07").getByText("Drag me").dragTo(day("2034-03-09"));
  await expect(cal).toContainText("Moved to Thu 9 Mar.");
  await expect(day("2034-03-09")).toContainText("10:00");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(day("2034-03-07")).toContainText("Drag me");
  expect(await page.evaluate(async (id) => (await (await fetch(`/api/app/posts/one?id=${id}`)).json()).day, id)).toBe("2034-03-07");
  await day("2034-03-10").getByRole("link", { name: /Fill this day/ }).click();
  await expect(page).toHaveURL(/day=2034-03-10/);
  await page.goto("/dashboard/calendar?day=2020-01-01");
  await expect(cal.getByRole("link", { name: /Fill this day/ })).toHaveCount(0);
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 44 (S56.4): the day list: note, add, Escape", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=x`);
  await page.goto("/dashboard/calendar");
  await page.evaluate(async () => {
    const send = async (path: string, body: unknown) => (await fetch(path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    for (const [title, time] of [["First", "10:00"], ["Second close", "11:00"], ["Third", "18:00"]]) {
      const p = await send("/api/app/posts", { kind: "text", platforms: ["x"], title, text: { x: "Hi" } });
      const ok = await send("/api/app/posts/update", { id: p.id, version: p.version, approved: true });
      await send("/api/app/schedule?tz=UTC", { items: [{ id: ok.id, version: ok.version, day: "2035-05-05", times: { x: time } }] });
    }
  });
  await page.goto("/dashboard/calendar?view=month&day=2035-05-05");
  const cal = page.locator("#u-calendar");
  await cal.locator('[data-day="2035-05-05"] a').click();
  const list = page.locator("#u-day");
  await expect(list.getByRole("heading")).toHaveText("Sat 5 May, 3 posts");
  await expect(list).toContainText("X gets 2 posts less than 3 hours apart");
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(cal.getByRole("heading", { level: 1 })).toHaveText("May 2035");
  await cal.locator('[data-day="2035-05-05"] a').click();
  await list.getByRole("link", { name: "+ Add a time" }).click();
  await expect(page).toHaveURL(/create\?day=2035-05-05/);
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 45 (S56.5): change the posting plan; scheduled posts stay", async ({ page }) => {
  await page.goto("/dashboard/calendar?day=2035-05-05");
  const plan = page.locator("#u-plan");
  await plan.getByRole("button", { name: "Change" }).click();
  await plan.getByLabel("How often").selectOption("three");
  await plan.getByLabel("Time").fill("08:30");
  await plan.getByRole("button", { name: "Save" }).click();
  await expect(plan).toContainText("Three days a week, ");
  await expect(plan).toContainText("8:30");
  await expect(page.locator('#u-calendar [data-day="2035-05-05"]')).toContainText("First");
  const saved = await page.evaluate(async () => (await (await fetch("/api/app/settings")).json()).settings.plan);
  expect(saved).toEqual({ days: ["Mon", "Wed", "Fri"], time: "08:30" });
  await plan.getByRole("button", { name: "Change" }).click();
  await plan.getByLabel("How often").selectOption("daily");
  await plan.getByLabel("Time").fill("19:00");
  await plan.getByRole("button", { name: "Save" }).click();
  await expect(plan).toContainText("Every day, ");
});

test("step 46 (S57.2): results: periods and tabs", async ({ page }) => {
  // Numbers as the platforms would give them.
  await page.route("**/api/app/posts", (route) =>
    route.fulfill({ json: { items: [{ id: "r1", title: "Seen a lot", day: "2020-01-01", deliveries: [{ platform: "youtube", state: "posted", views: 1200, likes: 3, comments: 1 }] }] } }),
  );
  await page.goto("/dashboard/results?period=all");
  const r = page.locator("#u-results");
  await expect(r.getByRole("heading", { level: 1 })).toHaveText("What is working");
  await expect(r).toContainText("A post on two platforms counts in both.");
  await expect(r).not.toContainText("compared with");
  await r.getByRole("link", { name: "7 days" }).click();
  await expect(r).toContainText("Last 7 days, compared with the 7 days before");
  await r.getByRole("navigation", { name: "Platform" }).getByRole("link", { name: "YouTube" }).click();
  await expect(page).toHaveURL(/platform=youtube/);
  await expect(r).not.toContainText("Views by platform");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("step 47 (S57.3): results with nothing to show, and a platform not connected", async ({ page, request }) => {
  await request.post(`${API}/__e2e/connected?list=youtube`);
  await page.route("**/api/app/posts", (route) => route.fulfill({ json: { items: [] } }));
  await page.goto("/dashboard/results");
  const r = page.locator("#u-results");
  await expect(r).toContainText("No numbers yet. They show here one day after your first post.");
  await expect(r.getByRole("link", { name: "Make a post" })).toBeVisible();
  await r.getByRole("navigation", { name: "Platform" }).getByRole("link", { name: "X", exact: true }).click();
  await expect(r.getByRole("heading", { level: 1 })).toHaveText("What is working on X");
  await expect(r).toContainText("X is not connected. Connect it to see its numbers here.");
  await expect(r.getByRole("link", { name: "Connect X" })).toHaveAttribute("href", /from=.*results/);
  await request.post(`${API}/__e2e/connected?list=`);
});

test("step 48 (S57.4): one tip, and its button picks the choice in Create", async ({ page }) => {
  const post = (id: string, kind: string, views: number) => ({ id, kind, title: id, day: "2020-01-01", deliveries: [{ platform: "youtube", state: "posted", views }] });
  await page.route("**/api/app/posts", (route) => route.fulfill({ json: { items: [post("Big", "image", 900), post("Mid", "text", 100), post("Low", "text", 5)] } }));
  await page.goto("/dashboard/results?period=all");
  const box = page.locator("#u-tip");
  await expect(box).toContainText("Your photo Big got more than twice the views of your next best post.");
  await box.getByRole("link", { name: "Make it now" }).click();
  await expect(page).toHaveURL(/create\?mode=one&type=image/);
  await expect(page.locator("#choice-one")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#choice-image")).toHaveAttribute("aria-pressed", "true");
});

test("step 49 (S58.1): settings tabs by link, phone list and back", async ({ page }) => {
  await page.goto("/dashboard/settings");
  const box = page.locator("#u-settings");
  await expect(box.getByRole("heading", { level: 2 })).toHaveText("My brand");
  for (const name of ["Video", "Audio", "Models", "Profile", "Notifications", "Billing"]) {
    await box.getByRole("navigation", { name: "Settings" }).getByRole("link", { name }).click();
    await expect(box.getByRole("heading", { level: 2 })).toHaveText(name);
    await expect(page).toHaveURL(new RegExp(`tab=${name.toLowerCase()}`));
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard/settings");
  await expect(box.locator("#u-row-brand")).toContainText("Language, topics, how it sounds");
  await box.locator("#u-row-audio").click();
  await expect(box.getByRole("heading", { level: 2 })).toHaveText("Audio");
  await box.getByRole("link", { name: "All settings" }).click();
  await expect(box.locator("#u-row-accounts")).toBeVisible();
});

test("step 50 (S58.2): my brand: five words, no sixth, remove, kept across tabs, saved", async ({ page }) => {
  await page.goto("/dashboard/settings?tab=brand");
  const form = page.locator("#u-brand");
  await expect(form.getByRole("button", { name: /^Remove / })).toHaveCount(3);
  await form.getByLabel("Add a word").selectOption("Warm");
  await form.getByLabel("Add a word").selectOption("Calm");
  await expect(form).toContainText("5 of 5 words. Remove one to add another");
  await expect(form.getByLabel("Add a word")).toHaveCount(0);
  await form.getByRole("button", { name: "Remove Warm" }).click();
  await form.getByLabel("Who is it for?").fill("Class 9 students");
  const tabs = page.getByRole("navigation", { name: "Settings" });
  await tabs.getByRole("link", { name: "Video" }).click();
  await tabs.getByRole("link", { name: "My brand" }).click();
  await expect(form.getByLabel("Who is it for?")).toHaveValue("Class 9 students");
  await expect(form).toContainText("Not saved yet.");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toContainText("Saved.");
  await page.reload();
  await expect(form.getByLabel("Who is it for?")).toHaveValue("Class 9 students");
});

test("step 51 (S58.3): add a logo and remove it; refuse, then accept a suggestion", async ({ page }) => {
  let n = 0;
  await page.route("**/api/app/brand/website", (route) => route.fulfill({ json: { topics: ["Chess"], audience: "Beginners", items: [{ id: `w${n++}`, kind: "website", name: "https://example.com" }] } }));
  await page.goto("/dashboard/settings?tab=brand");
  const added = page.locator("#u-added");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await added.getByLabel("Logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
  await expect(added).toContainText("Logo: logo.png");
  await added.getByRole("button", { name: "Remove logo.png" }).click();
  await expect(added).not.toContainText("Logo: logo.png");
  const before = await page.getByLabel("What do you teach?").inputValue();
  const read = async () => {
    await added.getByLabel("Your website address").fill("https://example.com");
    await added.getByRole("button", { name: "Read it" }).click();
  };
  await added.getByRole("button", { name: "Website" }).click();
  await read();
  await added.getByRole("button", { name: "No thanks" }).click();
  await expect(page.getByLabel("What do you teach?")).toHaveValue(before);
  await read();
  await added.getByRole("button", { name: "Use these" }).click();
  await expect(page.getByLabel("What do you teach?")).toHaveValue("Chess");
});

test("step 52 (S58.4): video settings: change each, save, none ticked", async ({ page }) => {
  await page.goto("/dashboard/settings?tab=video");
  const form = page.locator("#u-video");
  await form.getByLabel("Length").selectOption("90");
  await form.getByLabel("Aspect ratio").selectOption("16:9");
  await form.getByLabel("Editing style").selectOption("cinematic");
  await form.locator("label", { hasText: "Night" }).first().click();
  await form.locator("label", { hasText: "Karaoke" }).click();
  for (const box of await form.getByRole("checkbox").all()) await box.uncheck();
  await expect(form).toContainText("None ticked. You will pick each time you check a video.");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toContainText("Saved.");
  const video = await page.evaluate(async () => (await (await fetch("/api/app/settings")).json()).settings.video);
  expect(video).toMatchObject({ seconds: 90, aspect: "16:9", editStyle: "cinematic", theme: "night", captions: "karaoke", platforms: [] });
  await page.locator("#u-template").getByRole("button", { name: "Change" }).click();
  await expect(page.locator("#u-template")).toContainText("Template:");
  // Put back for the steps after.
  await page.evaluate(async () => fetch("/api/app/settings", { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify({ video: { seconds: 60, aspect: "9:16", editStyle: "clean", theme: "bright", captions: "box", platforms: ["youtube", "instagram"] } }) }));
});

test("step 53 (S58.5): audio: who speaks your videos, and the recorder", async ({ page }) => {
  await page.goto("/dashboard/settings?tab=audio");
  const box = page.locator("#u-audio");
  await expect(box).toContainText("Record once, about 30 seconds.");
  await expect(box.locator("#a-now")).toBeVisible();
});

test("step 54 (S58.6): models: pick Best, change one, saved", async ({ page }) => {
  const writers = [{ id: "claude/haiku", label: "Haiku: good, low price" }, { id: "claude/opus", label: "Opus: best, high price" }];
  const quick = { fast: { writer: "claude/haiku", voice: "fish/a" }, balanced: { writer: "claude/haiku", voice: "fish/a" }, best: { writer: "claude/opus", voice: "fish/a" } };
  let picked = { writer: "claude/haiku", voice: "fish/a" };
  await page.route("**/api/app/models", (route) => {
    if (route.request().method() === "POST") picked = { ...picked, ...(route.request().postDataJSON() as object) };
    const mix = (["balanced", "fast", "best"] as const).find((k) => quick[k].writer === picked.writer && quick[k].voice === picked.voice) ?? null;
    return route.fulfill({ json: { writers, voices: [{ id: "fish/a", label: "Fish" }, { id: "kokoro/b", label: "Free voice" }], picked, quick, mix, warning: null } });
  });
  await page.goto("/dashboard/settings?tab=models");
  const box = page.locator("#u-models");
  await box.getByRole("button", { name: /^Best/ }).click();
  await expect(box.getByLabel("Posts")).toHaveValue("claude/opus");
  await box.getByLabel("Audio").selectOption("kokoro/b");
  await expect(box).toContainText("You are using your own mix.");
  await expect(box).toContainText("Saved.");
});

test("step 55 (S58.7): profile: 24 hour clock, Español, six times", async ({ page }) => {
  await page.goto("/dashboard/settings?tab=profile");
  const form = page.locator("#u-profile");
  await form.getByLabel("Clock").selectOption("24");
  await form.getByLabel("App language").selectOption("es");
  for (let n = 0; n < 3; n++) await form.getByRole("button", { name: "Add a time" }).click();
  await expect(form.getByRole("button", { name: "Add a time" })).toHaveCount(0);
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toContainText("Saved.");
  await expect(page.locator('[data-page="create"]').first()).toContainText("Crear");
  const saved = await page.evaluate(async () => (await (await fetch("/api/app/settings")).json()).settings);
  expect([saved.clock, saved.usualTimes.length]).toEqual(["24", 6]);
  await page.evaluate(async () => fetch("/api/app/settings", { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify({ clock: "12", appLanguage: "en", usualTimes: ["09:00", "13:00", "19:00"] }) }));
});

test("step 56 (S58.8): notifications: change and reload", async ({ page }) => {
  await page.goto("/dashboard/settings?tab=notifications");
  const box = page.locator("#u-notifications");
  await expect(box).toContainText("A post failed: Always on");
  await box.getByRole("switch", { name: "A post went out" }).check();
  await expect(box).toContainText("Saved.");
  await page.reload();
  await expect(box.getByRole("switch", { name: "A post went out" })).toBeChecked();
  await box.getByRole("switch", { name: "A post went out" }).uncheck();
  await expect(box).toContainText("Saved.");
});

test("step 57 (S58.9): download your data; delete asks first", async ({ page }) => {
  await page.goto("/dashboard/settings?tab=profile");
  const box = page.locator("#u-data");
  const [file] = await Promise.all([page.waitForEvent("download"), box.getByRole("link", { name: "Download" }).click()]);
  expect(file.suggestedFilename()).toBe("my-posts.json");
  let asked = 0;
  await page.route("**/api/account/delete", (route) => (asked++, route.fulfill({ status: 403, json: { error: "The owner's account can't be deleted here" } })));
  await box.getByRole("button", { name: "Delete my account" }).click();
  await page.locator("#confirm-cancel").click();
  expect(asked).toBe(0);
  await box.getByRole("button", { name: "Delete my account" }).click();
  await page.locator("#confirm-ok").click();
  await expect(box).toContainText("can't be deleted here");
});

test("step 58 (S59.1): billing: what is left; no plan shown when none is set", async ({ page }) => {
  await page.goto("/dashboard/settings?tab=billing");
  const box = page.locator("#u-billing");
  await expect(box).toContainText("Left this month");
  await expect(box.locator("meter")).toHaveCount(2);
  await expect(box.locator("#u-plan-name")).toHaveCount(0);
});

test("step 59 (S60.2): the owner page turns a model off; no link to it in the app", async ({ page }) => {
  let on = true;
  await page.route("**/api/owner/ai", (route) => {
    if (route.request().method() === "POST") on = (route.request().postDataJSON() as { on: boolean }).on;
    return route.fulfill({ json: { quick: [], monthUsd: 1.5, todayUsd: 0, models: [{ id: "claude/haiku", label: "Haiku", on }], changes: [], stopped: [] } });
  });
  await page.goto("/dashboard/owner");
  const box = page.locator("#u-owner");
  await expect(box).toContainText("This month $1.50");
  const model = box.getByRole("checkbox", { name: /claude\/haiku/ });
  await model.click();
  await expect(model).not.toBeChecked();
  await expect(page.locator('a[href*="/dashboard/owner"]')).toHaveCount(0);
});

test("step 60 (S61.2, S61.3): every screen fits a phone and a tablet, and its controls have names", async ({ page }) => {
  test.setTimeout(120_000);
  const screens = ["create", "posts", "calendar", "calendar?view=month", "results", "accounts", "settings", "settings?tab=brand", "settings?tab=video", "settings?tab=audio", "settings?tab=models", "settings?tab=profile", "settings?tab=notifications", "settings?tab=billing"];
  const problems: string[] = [];
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    for (const screen of screens) {
      await page.goto(`/dashboard/${screen}`);
      await expect(page.locator(".uapp").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      problems.push(
        ...(await page.evaluate((where) => {
          const out: string[] = [];
          if (document.documentElement.scrollWidth > innerWidth) out.push(`${where}: scrolls sideways`);
          for (const el of document.querySelectorAll<HTMLElement>(".uapp :is(button,a[href],input,select,textarea)")) {
            if (!el.getClientRects().length) continue;
            const name = el.getAttribute("aria-label") || el.textContent?.trim() || el.getAttribute("title") || (el as HTMLInputElement).labels?.[0]?.textContent?.trim() || el.getAttribute("placeholder") || el.getAttribute("aria-labelledby");
            if (!name) out.push(`${where}: no name on ${el.outerHTML.slice(0, 120)}`);
          }
          return out;
        }, `${screen} at ${width}`)),
      );
    }
  }
  expect(problems).toEqual([]);
});

test("step 61 (S61.1): Arabic typed in the idea box reads right to left", async ({ page }) => {
  await page.goto("/dashboard/create");
  const box = page.locator(".uapp textarea").first();
  await box.fill("خمس طرق سهلة لتعليم القراءة");
  await expect(box).toHaveCSS("unicode-bidi", "plaintext");
  await box.fill("");
});

test("flag off: the old app, and the new addresses go to it", async ({ page, request }) => {
  await request.post(`${API}/__e2e/features?mode=open`);
  await page.addInitScript(() => localStorage.setItem("setupDone", "1"));
  await page.goto("/dashboard/posts");
  await expect(page).toHaveURL(/\/dashboard\/runs$/);
  await expect(page.locator("#sidenav a[data-page=drafts]")).toBeVisible();
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(page.locator("#tab-more")).toBeVisible();
});
