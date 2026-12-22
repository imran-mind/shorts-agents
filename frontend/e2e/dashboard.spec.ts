// End to end: the built React dashboard in Chrome, against the fixture API (backend/test/fixture-server.ts).
import { expect, test, type Page } from "@playwright/test";

// The fixture API runs with login on (E2E_AUTH=1): this session is already signed in as owner@example.com.
const SESSION = "e2e-fixture-session-token-0123456789abcdef";

/** Profile sections start collapsed (issue: accordion); the tests that use them open them all first. */
async function openAll(page: Page) {
  await page.locator("#acc-expand").click();
}

test.beforeEach(async ({ page, baseURL }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.context().addCookies([{ name: "shorts_session", value: SESSION, url: baseURL!, httpOnly: true, sameSite: "Strict" }]);
  page.on("dialog", (d) => void d.accept());
  // Most tests skip the first-visit setup screen; the setup test asks for a fresh visit.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("e2e-fresh")) localStorage.setItem("setupDone", "1");
  });
  await page.goto("/dashboard/runs");
  await expect(page.locator("#crumbs")).toBeVisible();
});

test("profile and KPIs come from local data; the sidebar has no connection pills", async ({ page }) => {
  await page.goto("/dashboard/profile"); await openAll(page);
  await expect(page.locator("#pv")).toContainText("@imranshaikh0404");
  await page.goto("/dashboard/analytics");
  await expect(page.locator("#kpis")).toContainText("Your normal");
  await expect(page.locator("#kpis")).toContainText("1 hit");
  await expect(page.locator("#pills")).toHaveCount(0);
  await expect(page.locator(".sidebar")).not.toContainText("YouTube key");
});

test("node graph: states and detail panels", async ({ page }) => {
  await expect(page.locator("#n-script")).toHaveAttribute("data-s", "done");
  await expect(page.locator("#n-approval")).toHaveAttribute("data-s", "you");
  // S40.2: the research brief: facts with source links, angles, myths, ranked sources, confidence.
  await expect(page.locator("#n-research")).toContainText("2 facts · 3 sources");
  await page.locator("#n-research").click();
  await expect(page.locator("#brief")).toContainText("Picked from fresh news: what is a RAG pipeline");
  await expect(page.locator("#brief-confidence")).toContainText("Medium confidence · some facts may be out of date · genre: Software development");
  await expect(page.locator("#brief")).toContainText("RAG combines a retriever with a text generator.");
  await expect(page.locator("#brief")).toContainText("The bot that reads first");
  await expect(page.locator("#brief")).toContainText("RAG retrains the model.");
  await expect(page.locator('#brief a[href="https://arxiv.org/abs/2005.11401"]').first()).toBeVisible();
  await expect(page.locator('#brief a[href^="javascript:"]')).toHaveCount(0);
  await page.locator("#n-factcheck").click();
  await expect(page.locator("#info")).toContainText("arxiv.org");
  // a javascript: source URL must not become a link
  await expect(page.locator('#info a[href^="javascript:"]')).toHaveCount(0);
  await page.locator("#n-video").click();
  await expect(page.locator("#info img.sheet")).toHaveCount(1);
  await page.locator("#n-framecheck").click();
  await expect(page.locator("#info video")).toHaveCount(1);
});

test("approve from the approval panel, then a tick starts", async ({ page }) => {
  await page.locator("#n-approval").click();
  await page.locator("#p-approve").click();
  await expect(page.locator("#job")).toContainText(/tick/i);
  await expect(page.locator("#n-approval")).not.toHaveAttribute("data-s", "you", { timeout: 10_000 });
});

test("plan button starts a job; a second command is refused while it runs", async ({ page }) => {
  const request = page.request; // shares the signed-in cookie
  await page.locator("#b-plan").click();
  await expect(page.locator("#job")).toContainText(/plan/i);
  const r = await request.post("/api/cmd?c=tick", { headers: { "x-shorts-dashboard": "1" } });
  expect(r.status()).toBe(409);
});

test("channel section: chart, what's working, every Short, needs you", async ({ page }) => {
  await page.getByRole("link", { name: "Analytics" }).click();
  await expect(page.locator("#bars rect")).toHaveCount(5);
  await expect(page.locator("#work")).toContainText("Myth");
  await expect(page.locator("#rows tr")).toHaveCount(5);
  await expect(page.locator("#rows")).toContainText("Hit → remake");
  // titles are escaped, never HTML
  await expect(page.locator("#rows b b")).toHaveCount(0);
});

test("the API refuses other sites and unknown files", async ({ page }) => {
  const request = page.request; // signed in, so unknown files are a 404 (not the 401 a stranger gets)
  expect((await request.post("/api/cmd?c=run")).status()).toBe(403); // no dashboard header
  expect((await request.post("/api/cmd?c=run", { headers: { "x-shorts-dashboard": "1", origin: "https://evil.example" } })).status()).toBe(403);
  expect((await request.get("/media?p=.env")).status()).toBe(404);
  expect((await request.get("/media?p=config.json")).status()).toBe(404);
});

test("narrow phone width: no horizontal page scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator("#m-research")).toBeVisible(); // #17: phones list the steps instead of the graph
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("video settings (E31): the editing style cards and the caption style save", async ({ page }) => {
  await page.goto("/dashboard/profile"); await openAll(page);
  await expect(page.locator("#set-edit-clean")).toHaveClass(/\bon\b/);
  await expect(page.locator("#set-edit .choice-card")).toHaveCount(5);
  await expect(page.locator("#set-captions")).toHaveValue("");
  await page.locator("#set-edit-energetic").click();
  await page.locator("#set-captions").selectOption("karaoke");
  await expect(page.locator("#set-msg")).toHaveText("Unsaved changes (2)");
  let sent: Record<string, unknown> = {};
  page.on("request", (r) => void (r.url().endsWith("/api/settings") && (sent = r.postDataJSON() as Record<string, unknown>)));
  await page.locator("#set-save").click();
  await expect(page.locator("#set-msg")).toHaveText("Saved: applies to the next new video.");
  expect(sent).toEqual({ editStyle: "energetic", captionStyle: "karaoke" });
  // Classic turns the engine off: no caption choice.
  await page.locator("#set-edit-classic").click();
  await expect(page.locator("#set-captions")).toHaveCount(0);
  await page.locator("#set-undo").click();
  await page.reload();
  await openAll(page);
  await expect(page.locator("#set-edit-energetic")).toHaveClass(/\bon\b/);
  await expect(page.locator("#set-captions")).toHaveValue("karaoke");
  // Put it back for the other tests (the fixture API keeps its state).
  await page.locator("#set-edit-clean").click();
  await page.locator("#set-captions").selectOption("");
  await page.locator("#set-save").click();
  await expect(page.locator("#set-msg")).toHaveText("Saved: applies to the next new video.");
});

test("video settings: changes wait for Save, then survive a reload", async ({ page }) => {
  await page.goto("/dashboard/profile"); await openAll(page);
  const lang = page.locator("#set-lang");
  const len = page.locator("#set-len");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(lang).toHaveValue("english");
  await expect(len).toHaveValue("55");
  await expect(len.locator("option")).toHaveCount(12);
  await expect(save).toBeDisabled();

  let posts = 0;
  page.on("request", (r) => void (r.url().endsWith("/api/settings") && posts++));
  await lang.selectOption("hinglish");
  await len.selectOption("30");
  await expect(page.locator("#set-msg")).toHaveText("Unsaved changes (2)");
  // The 2-second refresh doesn't reset unsaved choices, and nothing was sent yet.
  await page.waitForTimeout(3500);
  await expect(lang).toHaveValue("hinglish");
  expect(posts).toBe(0);
  await save.click();
  await expect(page.locator("#set-msg")).toHaveText("Saved: applies to the next new video.");
  expect(posts).toBe(1);
  await expect(page.locator("#p-format")).toContainText("≈30 s explainer Short (86–106 words)");
  await expect(save).toBeDisabled();

  await page.reload();
  await openAll(page);
  await expect(page.locator("#set-lang")).toHaveValue("hinglish");
  await expect(page.locator("#set-len")).toHaveValue("30");

  // Discard puts the saved values back without sending anything.
  await page.locator("#set-lang").selectOption("english");
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(page.locator("#set-lang")).toHaveValue("hinglish");
  await expect(save).toBeDisabled();

  // Put the fixture back for the other tests.
  await page.locator("#set-lang").selectOption("english");
  await page.locator("#set-len").selectOption("55");
  await save.click();
  await expect(page.locator("#p-format")).toContainText("≈55 s");
});

test("sidebar: every page has its own address, breadcrumb and title", async ({ page }) => {
  await expect(page.locator("#crumbs")).toHaveText(/Shorts Agent\s*›\s*Video generation/);
  for (const [name, hash, visible] of [
    ["Profile & settings", "/dashboard/profile", "#pv"],
    ["Create videos", "/dashboard/create", ".page[data-page=create] h1"],
    ["Analytics", "/dashboard/analytics", "#kpis"],
    ["Video generation", "/dashboard/runs", "#stage"],
  ] as const) {
    await page.getByRole("link", { name }).click();
    await expect(page).toHaveURL(new RegExp(hash.replaceAll("/", "\\/") + "$"));
    await expect(page.locator(".nav a[aria-current=page]")).toHaveText(name);
    await expect(page.locator("#crumbs")).toContainText(name);
    await expect(page.locator(visible)).toBeVisible();
    await expect(page).toHaveTitle(`${name} · Shorts Agent`);
  }
  // Only the current page is shown.
  await expect(page.locator(".page:not([hidden])")).toHaveCount(1);
  // A deep link opens its page.
  await page.goto("/dashboard/analytics");
  await expect(page.locator("#bars")).toBeVisible();
});

test("the page runs no inline script (CSP script-src 'self')", async ({ page }) => {
  const request = page.request; // shares the signed-in cookie
  const r = await request.get("/");
  expect(r.headers()["content-security-policy"]).toContain("script-src 'self';");
  const html = await r.text();
  expect(html).not.toMatch(/<script>(?!<)/);
  expect(html).toMatch(/<script type="module"[^>]* src="\/assets\/[^"]+\.js"/);
  // Through the proxy the API still refuses files outside its media folders.
  expect((await request.get("/media?p=../src/api/server.ts")).status()).toBe(404);
  expect((await request.get("/media?p=.env")).status()).toBe(404);
});

test("profile: voices and engines save; connections say what's missing and how to fix it", async ({ page }) => {
  await page.goto("/dashboard/profile"); await openAll(page);
  // E18: the voice lives in Audio settings, under Video settings.
  await expect(page.locator("#vset #set-voice")).toHaveCount(0);
  const engine = page.locator("#a-engine");
  await expect(engine.locator("option")).toHaveText(["Fish Audio · your own cloned voice", "Kokoro (local, free)", "Google Text-to-Speech (Chirp3-HD)", "Sarvam · Indian voices, or your own cloned voice"] /* E21: features.yml order */);
  await expect(engine).toHaveValue("google");
  const voice = page.locator("#a-voice");
  await expect(voice).toHaveValue("en-IN-Chirp3-HD-Fenrir");
  await expect(voice.locator("option")).toHaveCount(5);
  await expect(page.locator("#set-renderer")).toHaveCount(0); // Issue #95: no video engine or video model choice
  await voice.selectOption("en-IN-Chirp3-HD-Charon");
  await page.locator("#a-hvoice").selectOption("hi-IN-Chirp3-HD-Orus");
  await expect(page.locator("#a-msg")).toHaveText("Unsaved changes (2)");
  await page.locator("#a-save").click();
  await expect(page.locator("#a-msg")).toHaveText("Saved: Google voices your next new video.");
  await engine.selectOption("kokoro");
  await expect(page.locator("#a-kokoro")).toBeVisible();
  await expect(page.locator("#a-voice")).toHaveCount(0); // only the chosen voice's part shows
  await page.locator("#a-save").click();
  await expect(page.locator("#a-msg")).toHaveText(/Saved: Kokoro/);
  await page.reload();
  await openAll(page);
  await expect(page.locator("#a-engine")).toHaveValue("kokoro");
  await expect(page.locator("#a-now")).toHaveText("Free Kokoro voice");
  // Put them back.
  await page.locator("#a-engine").selectOption("google");
  await expect(page.locator("#a-voice")).toHaveValue("en-IN-Chirp3-HD-Charon");
  await expect(page.locator("#a-hvoice")).toHaveValue("hi-IN-Chirp3-HD-Orus");
  await page.locator("#a-voice").selectOption("en-IN-Chirp3-HD-Fenrir");
  await page.locator("#a-hvoice").selectOption("hi-IN-Chirp3-HD-Fenrir");
  await page.locator("#a-save").click();
  await expect(page.locator("#a-msg")).toHaveText(/Saved/);

  // S19.9: no Connections panel on Profile; the keys are on Set up.
  await expect(page.locator("#conns")).toHaveCount(0);
  await expect(page.locator("#p-setup a")).toHaveAttribute("href", "/dashboard/setup");
  // The fixture owner's .env had a YouTube API key and a Claude key: copied in, so the AI is ready; YouTube and Telegram aren't.
  await page.goto("/dashboard/setup");
  await expect(page.locator('[data-step="youtubeLogin"] .state')).toHaveText("Not connected");
  await expect(page.locator('[data-step="ai"] .state')).toHaveText("Connected");
  await expect(page.locator('[data-step="telegram"] .state')).toHaveText("Not connected");
  await expect(page.locator("#tg-token-saved")).toHaveText("not set");
  // Google voice and Storage are the same for every user: not listed.
  await expect(page.locator('[data-step="googleVoice"]')).toHaveCount(0);
  await expect(page.locator("#storage")).toHaveCount(0);
});

test("create videos: add ideas with + for tomorrow, edit one, delete one", async ({ page }) => {
  await page.goto("/dashboard/create");
  await expect(page.locator('#idea-days button[aria-selected=true]')).toContainText("Tomorrow");
  await expect(page.locator("#crumbs")).toContainText("Ideas · Tomorrow");
  await expect(page.locator("textarea#idea-text")).toHaveCount(0);
  await expect(page.locator("#idea-list li.empty")).toContainText("Press + to add one");
  await page.getByRole("button", { name: "Add an idea" }).click();
  const newIdea = page.getByRole("textbox", { name: "New idea" });
  await expect(newIdea).toBeFocused();
  // Escape closes the row without adding.
  await newIdea.press("Escape");
  await expect(page.locator("#idea-new")).toHaveCount(0);
  await page.getByRole("button", { name: "Add an idea" }).click();
  for (const idea of ["What is a REST API", "Why Docker images get big", "How DNS finds a website"]) {
    await page.locator("#idea-new").fill(idea);
    await page.locator("#idea-new").press("Enter");
    await expect(page.locator("#idea-msg")).toHaveText(/Added 1 idea/);
    await expect(page.locator("#idea-new")).toBeFocused(); // ready for the next one
    await expect(page.locator("#idea-new")).toHaveValue("");
  }
  await page.getByRole("button", { name: "Cancel" }).click();
  const rows = page.locator("#idea-list li");
  await expect(rows).toHaveCount(3);
  await expect(page.locator('#idea-days button[aria-selected=true] small')).toHaveText("3 ideas");

  await page.getByRole("button", { name: "Edit idea 2" }).click();
  const input = page.locator("#idea-list input");
  await input.fill("Why your Docker image is 2 GB");
  await input.press("Enter");
  await expect(rows.nth(1)).toContainText("Why your Docker image is 2 GB");

  await page.getByRole("button", { name: "Delete idea 1" }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Why your Docker image is 2 GB");
  await page.reload();
  await expect(page.locator("#idea-list li")).toHaveCount(2);

  // Clean up for the other tests.
  await page.getByRole("button", { name: "Delete idea 1" }).click();
  await expect(page.locator("#idea-list li:not(.empty)")).toHaveCount(1); // wait for the list before the next delete
  await page.getByRole("button", { name: "Delete idea 1" }).click();
  await expect(page.locator("#idea-list li.empty")).toBeVisible();
});

test("create videos: run mode switches, days, time and the daily cap save and survive a reload", async ({ page }) => {
  await page.goto("/dashboard/create");
  const mode = (m: string) => page.locator(`#mode [data-mode="${m}"]`);
  await expect(mode("scheduled")).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("#mode .chip[aria-pressed=true]")).toHaveCount(7);

  await page.locator('#mode .chip[data-day="Sun"]').click();
  await expect(page.locator("#mode-msg")).toHaveText(/Mon, Tue, Wed, Thu, Fri, Sat at/);
  await page.locator("#mode-time").fill("18:30");
  await page.locator("#mode-time").dispatchEvent("change");
  await expect(page.locator("#mode-msg")).toHaveText(/at 18:30/);
  await page.locator("#mode-max").selectOption("5");
  await expect(page.locator("#mode-msg")).toHaveText(/up to 5 a day/);
  await expect(page.locator("#ideas-rule")).toContainText("up to 5 of its ideas");
  await page.reload();
  await expect(page.locator('#mode .chip[data-day="Sun"]')).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#mode-time")).toHaveValue("18:30");
  await expect(page.locator("#mode-max")).toHaveValue("5");
  await expect(page.locator("#mode-next")).toContainText(/Next:|next tick/);

  await mode("on-demand").click();
  await expect(page.locator("#mode-msg")).toHaveText("Saved: videos only when you press Generate.");
  await expect(page.locator("#mode-sched")).toBeHidden();

  // Put the defaults back.
  await mode("scheduled").click();
  await expect(page.locator("#mode-sched")).toBeVisible();
  await page.locator('#mode .chip[data-day="Sun"]').click();
  await expect(page.locator("#mode-msg")).toHaveText(/every day/);
  await page.locator("#mode-time").fill("09:15");
  await page.locator("#mode-time").dispatchEvent("change");
  await expect(page.locator("#mode-msg")).toHaveText(/at 09:15/);
  await page.locator("#mode-max").selectOption("3");
  await expect(page.locator("#mode-msg")).toHaveText(/up to 3 a day/);
});

test("create videos: Generate with a prompt starts a run and opens Video generation", async ({ page }) => {
  await page.goto("/dashboard/create");
  await page.locator("#gen-prompt").fill("What is an AI model, in layman's terms");
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/generate"));
  await page.getByRole("button", { name: "Generate video" }).click();
  expect((await sent).postDataJSON()).toEqual({ prompt: "What is an AI model, in layman's terms" }); // #91: the saved Video settings decide the rest
  await expect(page).toHaveURL(/\/dashboard\/runs$/);
  await expect(page.locator("#crumbs")).toContainText("Video generation");
  // The fake run ends after half a second; then Generate is free again.
  await page.goto("/dashboard/create");
  await expect(page.getByRole("button", { name: "Let AI pick" })).toBeEnabled();
});

test("video generation: the terminal streams a run live in green, steps bright, errors red", async ({ page }) => {
  await page.goto("/dashboard/create");
  await page.locator("#gen-prompt").fill("What is an AI model");
  await page.getByRole("button", { name: "Generate video" }).click();
  await expect(page).toHaveURL(/\/dashboard\/runs$/);
  const term = page.locator("#term");
  await expect(term).toHaveClass(/live/);
  await expect(page.locator("#term-state")).toHaveText("LIVE");
  await expect(page.locator("#term-title")).toHaveText("run · What is an AI model");
  // Lines arrive while it runs, not all at once at the end.
  await expect(page.locator("#term-out .ln.step").first()).toBeVisible();
  const early = await page.locator("#term-out .ln").count();
  await expect(page.locator("#term-out .ln.step").last()).toHaveText("factcheck");
  expect(await page.locator("#term-out .ln").count()).toBeGreaterThan(early);
  await expect(page.locator("#term-out .ln.bad")).toContainText("failed to reach one source");
  await expect(page.locator("#term-out .ln.dim").first()).toContainText("cost: $0.31");
  // Live lines: each search Claude or research makes, in their own colour; finished calls and outliers green.
  await expect(page.locator("#term-out .ln.tool").first()).toHaveText('  🔎 YouTube search "ai model explained"');
  await expect(page.locator("#term-out .ln.tool")).toContainText(['🔎 YouTube search', "▸ Claude (sonnet): fact-checking 13 lines", '🔎 web search "how many parameters']);
  await expect(page.locator("#term-out .ln.good").first()).toContainText("★ outlier");
  expect(await page.locator("#term-out .ln.tool").first().evaluate((e) => getComputedStyle(e).color)).toBe("rgb(127, 231, 255)");
  // Green on black.
  expect(await page.locator("#term-out").evaluate((e) => getComputedStyle(e).color)).toBe("rgb(57, 255, 20)");
  expect(await term.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgb(5, 8, 5)");
  // When it ends the header says so and the output stays.
  await expect(page.locator("#term-state")).toHaveText("idle", { timeout: 10_000 });
  await expect(page.locator("#term-title")).toHaveText("run finished");
  await expect(page.locator("#term-out")).toContainText("Done. Claude cost: $0.31");
  await expect(page.locator("#term-out .ln")).toHaveCount(19);
});

test("phone width: no page scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const p of ["profile", "create", "runs", "analytics"]) {
    await page.goto(`/dashboard/${p}`);
    await expect(page.locator(`.page[data-page="${p}"]`)).toBeVisible();
    await page.waitForTimeout(300);
    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(scroll, p).toBeLessThanOrEqual(client);
  }
});

test("video generation: no run picker; Reset view clears the selected step and fits the graph", async ({ page }) => {
  await expect(page.locator("#date")).toHaveCount(0);
  await expect(page.locator("#fit")).toHaveCount(0);
  await page.locator("#n-script").click();
  await expect(page.locator("#n-script")).toHaveClass(/sel/);
  await expect(page.locator("#info h3")).toHaveText("Script");
  await page.locator("#zin").click();
  const zoomed = await page.locator("#world").getAttribute("style");
  await page.getByRole("button", { name: "Reset view" }).click();
  await expect(page.locator("#info h3")).toHaveText("Click any node");
  await expect(page.locator(".node.sel, [id^=n-].sel")).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard\/runs$/);
  expect(await page.locator("#world").getAttribute("style")).not.toBe(zoomed);
  // Still showing a run after polls (the panel stays reset).
  await page.waitForTimeout(2500);
  await expect(page.locator("#info h3")).toHaveText("Click any node");
});

test("video generation: Restart asks, then starts a new run from the first step on the same topic; the graph is shorter", async ({ page }) => {
  await page.goto("/dashboard/runs");
  const box = await page.locator("#stage").boundingBox();
  expect(box?.height ?? 999).toBeLessThanOrEqual(521); // min(520px, 60vh)

  // Dismissed: nothing starts. (This test answers each dialog itself, instead of beforeEach's accept-all.)
  page.removeAllListeners("dialog");
  let asked = "";
  page.once("dialog", (d) => ((asked = d.message()), void d.dismiss()));
  await page.getByRole("button", { name: "Restart" }).click();
  expect(asked).toMatch(/^Start a new run from the first step about "what is a RAG pipeline"\?/);
  await expect(page.locator("#job")).not.toContainText("Making a video");

  // Accepted: the same topic goes to /api/generate (run --new), the view resets and the status says so.
  await page.locator("#n-script").click();
  page.once("dialog", (d) => void d.accept());
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/generate"));
  await page.getByRole("button", { name: "Restart" }).click();
  expect((await sent).postDataJSON()).toEqual({ prompt: "what is a RAG pipeline" });
  await expect(page.locator("#info h3")).toHaveText("Click any node");
  await expect(page.locator("#job")).toContainText(/Making a video about "what is a RAG pipeline"|run is running/);
});

test("profile: collapsible card; edit a section, save, cancel", async ({ page }) => {
  await page.goto("/dashboard/profile");
  // Every section starts collapsed; its header opens and closes it.
  await expect(page.locator("#acc-channel-head")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("button", { name: "Edit channel" })).toBeHidden();
  await page.locator("#acc-channel-head").click();
  await expect(page.locator("#acc-channel-head")).toHaveAttribute("aria-expanded", "true");

  // Edit → change the niche → Save → survives a reload.
  await page.getByRole("button", { name: "Edit channel" }).click();
  const niche = page.getByLabel("Niche");
  const before = await niche.inputValue();
  await niche.fill("Backend and system design");
  await page.waitForTimeout(2500); // a refresh doesn't wipe what's typed
  await expect(niche).toHaveValue("Backend and system design");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.locator('.psec[data-sec="channel"]')).toContainText("Saved: every new script uses it.");
  await page.reload();
  await openAll(page);
  await expect(page.locator('.psec[data-sec="channel"]')).toContainText("Backend and system design");

  // Cancel discards.
  await page.getByRole("button", { name: "Edit channel" }).click();
  await page.getByLabel("Niche").fill("NOPE");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator('.psec[data-sec="channel"]')).toContainText("Backend and system design");

  // Posting: add a slot; a bad time zone is refused and the form stays open.
  await page.getByRole("button", { name: "Edit posting" }).click();
  await page.getByRole("button", { name: "+ Add a slot" }).click();
  await page.getByLabel("Time zone").fill("Mars/Base");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.locator("#pm-posting")).toContainText("unknown time zone");
  await page.getByRole("button", { name: "Cancel" }).click();

  // Put the niche back.
  await page.getByRole("button", { name: "Edit channel" }).click();
  await page.getByLabel("Niche").fill(before);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.locator('.psec[data-sec="channel"]')).toContainText(before);
});

test("connections: the owner's keys are their own saved keys like everyone's: copied once from .env, only masked (E16)", async ({ page }) => {
  await page.goto("/dashboard/setup");
  await expect(page.locator("#g-key-saved")).toHaveText("Saved: AIza••••••••9Zz1");
  await expect(page.locator("#ai-provider")).toHaveValue("claude");
  await expect(page.locator("#ai-key")).toHaveValue("sk-a••••••••6789");
  await expect(page.locator("#g-id-saved")).toHaveText("not set");
  await expect(page.locator("#setup")).not.toContainText("AIzaSyFAKE-fixture-key-abcdefghijkl9Zz1"); // never in full
  await expect(page.locator("#ai-missing")).toHaveCount(0);
  // The owner edits theirs the same way: a Telegram chat id saved, then removed.
  await page.locator("#tg-chat").fill("555000111");
  await page.getByRole("button", { name: "Save Telegram" }).click();
  await expect(page.locator("#tg-chat-saved")).toContainText("Saved:");
  await page.getByRole("button", { name: "Remove Telegram" }).click();
  await expect(page.locator("#tg-chat-saved")).toHaveText("not set");
});

test("first visit with missing connections opens setup; Skip stays skipped", async ({ page }) => {
  await page.evaluate(() => {
    sessionStorage.setItem("e2e-fresh", "1");
    localStorage.removeItem("setupDone");
  });
  await page.goto("/dashboard/runs");
  await expect(page).toHaveURL(/\/dashboard\/setup$/);
  await expect(page.locator(".page:not([hidden]) h1")).toHaveText("Connect your accounts");
  await expect(page.locator("#setup-count")).toHaveText("1 of 3 connected.");
  await expect(page.locator('[data-step="ai"]')).toContainText("Connected");
  await expect(page.locator('[data-step="youtubeLogin"]')).toContainText("Not connected");
  await expect(page.locator('[data-step="telegram"]')).toContainText("@BotFather");
  // Find my chat ID runs telegram-id as a job and shows its output.
  await page.getByRole("button", { name: "Find my chat ID" }).click();
  await expect(page.locator("#out-telegram-id")).toBeVisible();
  // E17: the Google guide says to publish the app ("In production"), and Check my keys prints a line per key.
  await expect(page.locator("#google-guide")).toContainText("In production");
  await expect(page.locator("#google-guide")).toContainText("every 7 days");
  await expect(async () => {
    // One job at a time: until Find my chat ID's job ends, this answers "still running"; press again.
    await page.getByRole("button", { name: "Check my keys" }).click();
    await expect(page.locator("#out-check-keys")).toContainText("FIX YouTube login: Keys saved: press Connect YouTube", { timeout: 4000 });
  }).toPass({ timeout: 20_000 });
  await expect(page.locator("#out-check-keys")).toContainText("1 to fix");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profile$/);
  await page.goto("/dashboard/runs");
  await expect(page).toHaveURL(/\/dashboard(\/runs)?$/);
  await expect(page.locator("#n-research")).toBeVisible();
});

test("loaders: a save shows a spinner on its button and a progress bar, then both go away", async ({ page }) => {
  await page.goto("/dashboard/profile"); await openAll(page);
  await page.route("**/api/settings", async (route) => {
    await new Promise((r) => setTimeout(r, 900));
    await route.continue();
  });
  await page.locator("#set-len").selectOption("30");
  const save = page.locator("#set-save");
  await save.click();
  await expect(save).toHaveAttribute("aria-busy", "true");
  await expect(save).toBeDisabled();
  await expect(save.locator(".spin")).toBeVisible();
  await expect(save).toContainText("Saving…");
  await expect(page.locator("#progress")).toBeVisible();
  await expect(page.locator("#set-msg")).toContainText("Saved");
  await expect(page.locator("#progress")).toBeHidden();
  await expect(page.locator('#vset button[aria-busy="true"]')).toHaveCount(0);
  // Every page uses the same loader: an idea added with Enter spins its Add button too.
  await page.unroute("**/api/settings");
  await page.route("**/api/ideas", async (route) => {
    await new Promise((r) => setTimeout(r, 900));
    await route.continue();
  });
  await page.goto("/dashboard/create");
  await page.getByRole("button", { name: "Add an idea" }).click();
  await page.getByLabel("New idea").fill("Why GPUs love matrix maths");
  await page.getByLabel("New idea").press("Enter");
  await expect(page.locator("#progress")).toBeVisible();
  await expect(page.locator("#progress")).toBeHidden();
  await expect(page.getByText("Why GPUs love matrix maths")).toBeVisible();
});

test("video layout (E22): default in Video settings, per video on Create, a badge and the right frame on drafts", async ({ page }) => {
  await page.goto("/dashboard/profile"); await openAll(page);
  const cards = page.getByRole("radiogroup", { name: "Video layout" });
  await expect(cards.getByRole("radio")).toHaveCount(2);
  const reel = cards.locator('[data-layout="reel"]');
  const desk = cards.locator('[data-layout="desktop"]');
  await expect(reel).toHaveAttribute("aria-checked", "true"); // the default: what the app always made
  await expect(reel).toContainText("Reel 9:16");
  await expect(reel).toContainText("1080 × 1920");
  await expect(reel).toContainText("YouTube Shorts");
  await expect(desk).toContainText("Desktop 16:9");
  await expect(desk).toContainText("1920 × 1080");
  // Arrow keys move the choice like a radio group; Save keeps it.
  await reel.focus();
  await page.keyboard.press("ArrowRight");
  await expect(desk).toHaveAttribute("aria-checked", "true");
  await expect(desk).toBeFocused();
  await expect(page.locator("#set-msg")).toContainText("Unsaved changes (1)");
  await page.locator("#set-save").click();
  await expect(page.locator("#set-msg")).toContainText("Saved");
  await expect(page.locator("#p-format")).toContainText("explainer video, 16:9");

  // #91: Make a video now has no Layout, Write with or Template pickers: the video uses the saved settings.
  await page.goto("/dashboard/create");
  await expect(page.getByRole("radiogroup", { name: "Layout of this video" })).toHaveCount(0);
  await expect(page.locator("#gen-writer")).toHaveCount(0);
  await expect(page.locator("#gen-tpl-change")).toHaveCount(0);
  await expect(page.locator("#gen-settings")).toContainText("Uses your Video settings");
  let sent: unknown = null;
  await page.route("**/api/generate", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ message: "Waiting in line (1st): it starts by itself when the server is free", queued: 1 }) });
  });
  await page.locator("#gen-prompt").fill("What is DNS");
  await page.locator("#gen-go").click();
  await expect(page.locator("#gen-msg")).toContainText("Waiting in line");
  expect(sent).toEqual({ prompt: "What is DNS" });
  await page.unroute("**/api/generate");

  // Back to the reel default, as the other tests expect.
  const back = await page.request.post("/api/settings", { headers: { "x-shorts-dashboard": "1" }, data: { layout: "reel" } });
  expect(back.status()).toBe(200);

  // Drafts: each card has its layout's badge; a 16:9 video plays in a wide frame, a 9:16 one in a tall one.
  await page.goto("/dashboard/drafts?date=2026-12-02");
  const e06 = page.locator('.dcard[data-ep="e06"]');
  await expect(e06.locator(".lbadge")).toHaveText("16:9");
  // E23: what each step cost and which AI did it; a fallback says so.
  await e06.locator(".dcosts summary").click();
  await expect(e06.locator(".dcosts summary")).toHaveText("Cost by step · written with Gemini · Gemini 3.5 Flash-Lite");
  await expect(e06.locator(".dcosts li").nth(1)).toHaveText("Script · $0.004 · Gemini 3.5 Flash-Lite");
  await expect(e06.locator(".dcosts li.fb")).toHaveText("Fact check · $0.05 · Haiku 5.5 (fallback)");
  await e06.getByRole("button", { name: "Play e06" }).click();
  const box = await e06.locator("video").boundingBox();
  expect(box!.width).toBeGreaterThan(box!.height);
  await page.goto("/dashboard/drafts?date=2026-12-04");
  const e07 = page.locator('.dcard[data-ep="e07"]');
  await expect(e07.locator(".lbadge")).toHaveText("9:16");
  await e07.getByRole("button", { name: "Play e07" }).click();
  const tall = await e07.locator("video").boundingBox();
  expect(tall!.height).toBeGreaterThan(tall!.width);

  // S22.7: a waiting video can be made in the other layout: it asks first, with what it costs, then sends the request.
  await page.goto("/dashboard/drafts?date=2026-11-28");
  const e08 = page.locator('.dcard[data-ep="e08"]');
  const sw = e08.getByRole("button", { name: "Make it 16:9" });
  await expect(sw).toBeVisible();
  await page.goto("/dashboard/drafts?date=2026-12-02");
  await expect(page.locator('.dcard[data-ep="e06"]').getByRole("button", { name: /Make it/ })).toHaveCount(0); // not waiting: no switch
  await page.goto("/dashboard/drafts?date=2026-11-28");
  let asked = "";
  page.once("dialog", (d) => void (asked = d.message())); // the suite accepts every dialog
  let body: unknown = null;
  await page.route("**/api/relayout*", async (route) => {
    body = [new URL(route.request().url()).searchParams.get("ep"), route.request().postDataJSON()];
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ message: "Making e08 in Desktop 16:9: it comes back for your approval" }) });
  });
  await sw.click();
  await expect(page.locator("#d-msg")).toContainText("Making e08 in Desktop 16:9");
  expect(asked).toMatch(/^Make e08 in Desktop 16:9\? Same script, voice and scenes, .*about \d+ min, no AI cost\. It comes back as v2/);
  expect(body).toEqual(["e08", { layout: "desktop" }]);
  await page.unroute("**/api/relayout*");
  // The API refuses a video that isn't waiting.
  const refused = await page.request.post("/api/relayout?ep=e06", { headers: { "x-shorts-dashboard": "1" }, data: { layout: "reel" } });
  expect(refused.status()).toBe(400);
});

test("sidebar: hide to an icon rail, show again, remembered after a reload; no toggle at phone width", async ({ page }) => {
  await page.goto("/dashboard/profile"); await openAll(page);
  const toggle = page.getByRole("button", { name: "Hide menu" });
  const label = page.locator('.nav a[data-page="create"] span');
  await expect(label).toBeVisible();
  const wide = (await page.locator("main").boundingBox())!.width;
  await toggle.click();
  await expect(page.getByRole("button", { name: "Show menu" })).toHaveAttribute("aria-expanded", "false");
  await expect(label).toBeHidden();
  // Icons still lead to each page and say where they go.
  await expect(page.getByRole("link", { name: "Create videos" })).toHaveAttribute("title", "Create videos");
  await expect.poll(async () => (await page.locator("main").boundingBox())!.width).toBeGreaterThan(wide + 100);
  await page.reload();
  await expect(label).toBeHidden();
  await page.getByRole("link", { name: "Create videos" }).click();
  await expect(page).toHaveURL(/\/dashboard\/create$/);
  await page.getByRole("button", { name: "Show menu" }).click();
  await expect(label).toBeVisible();
  await page.reload();
  await expect(label).toBeVisible();
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.locator("#sidetoggle")).toBeHidden();
});

test("video drafts: the week strip marks days with videos; a day shows its cards with cost and time; play; approve", async ({ page }) => {
  await page.goto("/dashboard/drafts?date=2026-12-04");
  await expect(page.locator("#cal-month")).toHaveText("December 2026");
  await expect(page.locator('#drafts [data-day="2026-12-04"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('#drafts [data-day="2026-12-04"]')).toHaveAccessibleName(/1 video/);
  await expect(page.locator('#drafts [data-day="2026-12-02"] b')).toHaveText("1");
  await expect(page.locator('#drafts [data-day="2026-12-03"] b')).toHaveCount(0);
  await expect(page.locator("#crumbs")).toContainText("Video drafts›Fri 4 Dec");

  const e07 = page.locator('.dcard[data-ep="e07"]');
  await expect(e07.locator("h3")).toHaveText("What Is a RAG Pipeline?");
  await expect(e07).toContainText("e07 · v1 · 58 s");
  await expect(e07.locator(".dstats")).toContainText("Cost$1.06");
  await expect(e07.locator(".dstats")).toContainText("Made in13 min"); // 60 s + 720 s + 20 s, publish not counted

  // Play swaps the cover for the video.
  await e07.getByRole("button", { name: "Play e07" }).click();
  await expect(e07.locator("video")).toBeVisible();

  // Another day: picked with the keyboard.
  await page.locator('#drafts [data-day="2026-12-04"]').focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator('#drafts [data-day="2026-12-02"]')).toBeFocused();
  await page.keyboard.press("Enter");
  const e06 = page.locator('.dcard[data-ep="e06"]');
  await expect(e06.locator(".dstats")).toContainText("Made in≈ 13 min");
  await expect(e06.locator(".dbadge")).toHaveText("Private on YouTube");
  await expect(e06.getByRole("link", { name: "Open in YouTube Studio" })).toHaveAttribute("href", "https://studio.youtube.com/video/e06privatey/edit");
  await expect(e06.getByRole("button", { name: "Approve" })).toHaveCount(0);

  // An empty day.
  await page.locator('#drafts [data-day="2026-12-03"]').click();
  await expect(page.getByText("No videos made on this day.")).toBeVisible();
  // The strip is one week, Monday first: 30 Nov – 6 Dec.
  const strip = page.locator("#drafts [data-day]");
  await expect(strip).toHaveCount(7);
  await expect(strip.first()).toHaveAttribute("data-day", "2026-11-30");
  await expect(strip.last()).toHaveAttribute("data-day", "2026-12-06");

  // The keyboard crosses into the previous week; Next week comes back to the picked weekday.
  await page.locator('#drafts [data-day="2026-11-30"]').focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator('#drafts [data-day="2026-11-29"]')).toBeFocused();
  await expect(strip.first()).toHaveAttribute("data-day", "2026-11-23");
  await expect(page.locator("#cal-month")).toHaveText("November 2026");
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(page.locator('#drafts [data-day="2026-12-03"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#cal-month")).toHaveText("December 2026");

  // Previous week: the same weekday a week back, and the month and year follow it.
  await page.getByRole("button", { name: "Previous week" }).click();
  await expect(page.locator("#cal-month")).toHaveText("November 2026");
  await expect(page.locator('#drafts [data-day="2026-11-26"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('#drafts [data-day="2026-11-28"] b')).toHaveText("2");
  await page.locator('#drafts [data-day="2026-11-28"]').click();

  // Approve a waiting video from its card (no cover: the card still works).
  const e08 = page.locator('.dcard[data-ep="e08"]');
  await expect(e08.locator(".dbadge")).toHaveText("Waiting for you");
  await expect(e08.locator(".dstats")).toContainText("Made in—");
  await e08.getByRole("button", { name: "Approve" }).click();
  await expect(page.locator("#d-msg")).toContainText("Approved e08 v1");
  await expect(e08.locator(".dbadge")).toHaveText("Approved");
  await expect(page.locator('#drafts [data-day="2026-11-28"] b')).toHaveText("2");

  // Reject asks first (with an optional reason), then the card says so and has no buttons.
  const e09 = page.locator('.dcard[data-ep="e09"]');
  await e09.getByRole("button", { name: "Reject" }).click();
  await expect(page.locator("#d-msg")).toContainText("Rejected e09 v1: it won't be published.");
  await expect(e09.locator(".dbadge")).toHaveText("Rejected");
  await expect(e09.getByRole("button")).toHaveCount(2); // only Play and Download (E34: a rejected video can still be posted by hand)

  // A phone: the whole week fits, nothing scrolls sideways.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.locator("#drafts .wday").first().scrollIntoViewIfNeeded();
  await expect(page.locator('#drafts [data-day="2026-11-29"]')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("login: signed out shows the login page; a wrong code is refused; the right one signs in; reload stays; Log out", async ({ page, context }) => {
  await context.clearCookies();
  await page.goto("/dashboard");
  await expect(page.locator("#login")).toBeVisible();
  await expect(page.locator("#crumbs")).toHaveCount(0);
  await expect(page).toHaveTitle("Sign in · Let's Go Social");
  await expect(page).toHaveURL(/\/login$/);

  await page.locator("#b-send-code").click();
  await expect(page.locator("#login-msg")).toHaveText("Type a valid email address");
  await page.locator("#login-email").fill("New@Example.com");
  await page.locator("#b-send-code").click();
  await expect(page.locator("#login-to")).toHaveText("new@example.com");
  await expect(page.locator("#login-msg")).toContainText("Code sent");
  await expect(page.locator("#b-resend")).toBeDisabled();
  await expect(page.locator("#b-resend")).toHaveText(/Resend in \d+ s/);

  await page.locator("#login-code").fill("000000");
  await page.locator("#b-verify").click();
  await expect(page.locator("#login-msg")).toHaveText("That code is wrong: 4 tries left");
  await page.locator("#login-code").fill("123 456"); // pasted with a space
  await expect(page.locator("#login-code")).toHaveValue("123456");
  await page.locator("#b-verify").click();

  // E35: signing in lands on the platform picker.
  await expect(page.locator("#picker")).toBeVisible();
  await expect(page.locator("#picker")).toContainText("new@example.com");
  await page.reload();
  await expect(page.locator("#picker")).toContainText("new@example.com");
  await page.locator("#pick-shorts").click();
  await expect(page.locator("#who")).toContainText("new@example.com");

  await page.locator("#b-logout").click();
  await expect(page.locator("#login")).toBeVisible();
  await page.reload();
  await expect(page.locator("#login")).toBeVisible();
});

test("login: a session that ends while the dashboard is open goes back to the login page", async ({ page, context }) => {
  await expect(page.locator("#who")).toContainText("owner@example.com");
  await context.clearCookies(); // the next state poll gets 401
  await expect(page.locator("#login")).toBeVisible({ timeout: 10_000 });
});

test("a second user: their own empty profile with Connect YouTube and their own connections; the owner's data stays hidden", async ({ page, context }) => {
  await context.clearCookies();
  await page.goto("/dashboard/runs");
  await page.locator("#login-email").fill("second@example.com");
  await page.locator("#b-send-code").click();
  await page.locator("#login-code").fill("123456");
  await page.locator("#b-verify").click();
  await expect(page.locator("#who")).toContainText("second@example.com");

  await page.goto("/dashboard/profile"); await openAll(page);
  await expect(page.locator("#b-yt-connect")).toHaveAttribute("href", "/api/youtube/connect");
  await expect(page.locator("#pv")).not.toContainText("imranshaikh0404");
  await expect(page.locator("#pv")).toContainText("Channel name");
  await expect(page.locator("#conns")).toHaveCount(0);

  await page.goto("/dashboard/drafts");
  await expect(page.locator("body")).not.toContainText("e05");

  await page.goto("/dashboard/setup");
  await expect(page.locator("#setup-count")).toHaveText("0 of 3 connected.");
  await page.locator("#tg-token").fill("not-a-token");
  await page.locator("#tg-save").click();
  await expect(page.locator("#tg-msg")).toContainText("BotFather");
  await page.locator("#tg-token").fill("123456789:AAH-abcdefghijklmnopqrstuvwxyz012345");
  await page.locator("#tg-chat").fill("555000111");
  await page.locator("#tg-save").click();
  await expect(page.locator("#tg-msg")).toHaveText("Saved");
  await expect(page.locator("#setup-count")).toHaveText("1 of 3 connected.");
  await expect(page.locator("#tg-token-saved")).toContainText("Saved: 1234");

  await page.goto("/dashboard/create");
  await page.locator("#gen-prompt").fill("what is a token");
  await page.locator("#gen-go").click();
  await expect(page.locator("#gen-msg")).toContainText("Connect YouTube first");
});

test("a user's own keys in Set up: YouTube app, AI choice and key, removed again (E16)", async ({ page, context }) => {
  await context.clearCookies();
  await page.goto("/dashboard/runs");
  await page.locator("#login-email").fill("third@example.com");
  await page.locator("#b-send-code").click();
  await page.locator("#login-code").fill("123456");
  await page.locator("#b-verify").click();
  await expect(page.locator("#who")).toContainText("third@example.com");

  await page.goto("/dashboard/setup");
  // YouTube: their own app; the client ID and secret go together; saved keys show only masked.
  await expect(page.locator("#google-state")).toHaveText("Add your YouTube app keys, then press Connect YouTube");
  await expect(page.locator("#google-redirect")).toHaveText("http://127.0.0.1:4789/api/youtube/callback");
  await page.locator("#g-id").fill("987654321-ownclient.apps.googleusercontent.com");
  await page.locator("#g-save").click();
  await expect(page.locator("#g-msg")).toContainText("go together");
  await page.locator("#g-secret").fill("GOCSPX-own-secret-abcdefghijklmnop");
  await page.locator("#g-key").fill("not-a-key");
  await page.locator("#g-save").click();
  await expect(page.locator("#g-msg")).toContainText("AIza");
  await page.locator("#g-key").fill("AIzaSyOWN-key-abcdefghijklmnopqrstuvwxy");
  await page.locator("#g-save").click();
  await expect(page.locator("#g-msg")).toHaveText("Saved");
  await expect(page.locator("#google-state")).toHaveText("Your YouTube app is saved: press Connect YouTube");
  await expect(page.locator("#g-secret-saved")).toContainText("GOCS••••••••mnop");
  await expect(page.locator("#setup")).not.toContainText("GOCSPX-own-secret-abcdefghijklmnop");
  await expect(page.locator("#keys-yt-connect")).toHaveAttribute("href", "/api/youtube/connect");
  // Layout: the how-to steps are plain list items (not connection boxes), and nothing scrolls sideways.
  await expect(page.locator("#setup .how li").first()).toHaveCSS("border-top-style", "none");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // AI: Claude by default with an empty key box (none saved), and it says the key is missing.
  await expect(page.locator("#ai-provider")).toHaveValue("claude");
  await expect(page.locator('label[for="ai-key"]')).toHaveText("Claude API key");
  await expect(page.locator("#ai-key")).toHaveValue("");
  await expect(page.locator("#ai-key")).toBeEditable();
  await expect(page.locator("#ai-missing")).toHaveText("Add your Claude API key in Set up");
  await expect(page.locator('[data-step="ai"] .state')).toHaveText("Not connected");
  // Pick OpenAI in the dropdown: its own key box, empty; a Claude key is refused; one Save stores key + model.
  await page.locator("#ai-provider").selectOption("openai");
  await expect(page.locator('label[for="ai-key"]')).toHaveText("OpenAI API key");
  await expect(page.locator("#ai-key")).toHaveValue("");
  await page.locator("#ai-model").selectOption("gpt-5.4"); // E21: the enabled models (the fixture runs with all of them on)
  await page.locator("#ai-key").fill("sk-ant-api03-this-is-a-claude-key-xyz");
  await page.locator("#ai-save").click();
  await expect(page.locator("#ai-msg")).toContainText("OpenAI API key starts with sk-");
  await page.locator("#ai-key").fill("sk-proj-third-abcdefghijklmnopqrstuvwx");
  await page.locator("#ai-save").click();
  await expect(page.locator("#ai-msg")).toHaveText("Saved: OpenAI (gpt-5.4) writes your next videos");
  await expect(page.locator("#ai-missing")).toHaveCount(0);
  await expect(page.locator('[data-step="ai"] .state')).toHaveText("Connected");
  // The saved key now shows masked and read-only; Show reveals it on this computer, Hide masks it again.
  await expect(page.locator("#ai-key")).toHaveValue("sk-p••••••••uvwx");
  await expect(page.locator("#ai-key")).not.toBeEditable();
  await expect(page.locator("#ai-key-state")).toHaveText("Saved in your account (encrypted)");
  await page.locator("#ai-key-show").click();
  await expect(page.locator("#ai-key")).toHaveValue("sk-proj-third-abcdefghijklmnopqrstuvwx");
  await page.locator("#ai-key-hide").click();
  await expect(page.locator("#ai-key")).toHaveValue("sk-p••••••••uvwx");
  // Change opens an empty box; Cancel goes back to the saved one.
  await page.locator("#ai-key-change").click();
  await expect(page.locator("#ai-key")).toHaveValue("");
  await expect(page.locator("#ai-key")).toBeEditable();
  await page.locator("#ai-key-cancel").click();
  await expect(page.locator("#ai-key")).toHaveValue("sk-p••••••••uvwx");
  // Back to Claude in the dropdown: Claude's box, still empty (nothing saved), until Save.
  await page.locator("#ai-provider").selectOption("claude");
  await expect(page.locator('label[for="ai-key"]')).toHaveText("Claude API key");
  await expect(page.locator("#ai-key")).toHaveValue("");
  await page.locator("#ai-provider").selectOption("openai");
  await expect(page.locator("#ai-spend")).toHaveText("This month: $0.00 Claude · $0.00 OpenAI · $0.00 Gemini");

  // YouTube not connected yet, AI ready.
  await expect(page.locator("#setup-count")).toHaveText("1 of 3 connected.");
  await expect(page.locator("#ai-provider")).toHaveValue("openai");

  // Remove takes the keys away again.
  await page.locator("#ai-remove").click();
  await expect(page.locator("#ai-missing")).toHaveText("Add your OpenAI API key in Set up");
  await expect(page.locator("#ai-key")).toHaveValue("");
  await page.locator("#g-remove").click();
  await expect(page.locator("#google-state")).toHaveText("Add your YouTube app keys, then press Connect YouTube");

  // Voice (E18: in Audio settings): the free Kokoro voice until the user adds their own Google key; Remove goes back to Kokoro.
  await page.goto("/dashboard/profile"); await openAll(page);
  const voice = page.locator("#a-now");
  await expect(voice).toContainText("Free Kokoro voice");
  // E21: a new user starts on the feature config's default voice (Fish); pick Google to add its key.
  await expect(voice).toContainText("add your Fish Audio key");
  await page.locator("#a-engine").selectOption("google");
  await page.locator("#a-save").click();
  await expect(voice).toContainText("add your Google key");
  await page.locator("#a-key").fill("not-a-key");
  await page.locator("#a-save").click();
  await expect(page.locator("#a-msg")).toContainText("starts with AIza");
  await page.locator("#a-key").fill("AIzaSyVOICE-amy-key-abcdefghijklmnopq12");
  await page.locator("#a-save").click();
  await expect(voice).toHaveText("Google voice");
  await expect(page.locator("#a-key")).toHaveValue("AIza••••••••pq12");
  await expect(page.locator("#a-key-state")).toHaveText("Saved in your account (encrypted)");
  await page.locator("#a-key-remove").click();
  await expect(voice).toContainText("Free Kokoro voice");
  await expect(voice).toContainText("add your Google key");
  await expect(page.locator("#a-key")).toHaveValue("");
});

test("the line for the server (E17): a user's video waits behind another's, shows its place, can be cancelled, and starts by itself", async ({ page, context, browser, baseURL }) => {
  const H = { "x-shorts-dashboard": "1" };
  // A new user, ready to make videos: a channel name and their own Claude key.
  await context.clearCookies();
  await page.goto("/dashboard/runs");
  await page.locator("#login-email").fill("queue@example.com");
  await page.locator("#b-send-code").click();
  await page.locator("#login-code").fill("123456");
  await page.locator("#b-verify").click();
  await expect(page.locator("#who")).toContainText("queue@example.com");
  const channel = { section: "channel", values: { channel: "Queue Tests", handle: "", niche: "Tech", audience: "Developers", description: "Short explainers for queue tests." } };
  expect((await page.request.post("/api/profile", { headers: H, data: channel })).status()).toBe(200);
  expect((await page.request.post("/api/connections/keys", { headers: H, data: { values: { ANTHROPIC_API_KEY: "sk-ant-api03-queue-user-abcdefghijklmnop" } } })).status()).toBe(200);

  // The owner's video is being made (another browser, the owner's session).
  const owner = await browser.newContext({ baseURL });
  await owner.addCookies([{ name: "shorts_session", value: SESSION, url: baseURL!, httpOnly: true, sameSite: "Strict" }]);
  const ownerRun = async () => expect((await owner.request.post("/api/cmd?c=plan", { headers: H })).status()).toBe(202);
  await expect(ownerRun).toPass({ timeout: 15_000 }); // an earlier test's job may still be ending

  // This user's video waits, 1st in line, with a Cancel on every page.
  await page.goto("/dashboard/create");
  await expect(page.locator("#gen-daily")).toHaveText("1 of 1 videos left today"); // E24: the daily quota (default 1)
  await page.locator("#gen-prompt").fill("Why queues matter");
  await page.locator("#gen-go").click();
  await expect(page.locator("#gen-msg")).toContainText("Waiting in line (1st)");
  await expect(page.locator("#waiting")).toContainText("Why queues matter");
  await expect(page.locator("#waiting")).toContainText("1st in line");
  await expect(page.locator("#gen-go")).toBeDisabled();
  await page.locator("#waiting-cancel").click();
  await expect(page.locator("#waiting")).toHaveCount(0);

  // Waiting again: when the owner's video is done, this one starts by itself.
  await page.locator("#gen-ai").click();
  await expect(page.locator("#waiting")).toContainText("1st in line");
  await expect(page.locator("#waiting")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('.nav a[data-page="runs"] .live')).toBeVisible();
  await owner.close();
});

test("daily video quota (E24): the owner's Admin → Users sets a limit; the user sees the banner, the counter and disabled buttons", async ({ page, context, browser, baseURL }) => {
  const H = { "x-shorts-dashboard": "1" };
  // The owner sees no counter, and has Users in the menu.
  await page.goto("/dashboard/create");
  await expect(page.locator("#gen-daily")).toHaveCount(0);
  await expect(page.locator("#quota-banner")).toHaveCount(0);
  await expect(page.locator('.nav a[data-page="admin"]')).toBeVisible();

  // A tester signs in once (so the owner can see them), then the owner gives them 0 videos a day.
  const tester = await browser.newContext({ baseURL });
  const tp = await tester.newPage();
  await tp.goto("/dashboard/runs");
  await tp.locator("#login-email").fill("tester@example.com");
  await tp.locator("#b-send-code").click();
  await tp.locator("#login-code").fill("123456");
  await tp.locator("#b-verify").click();
  await expect(tp.locator("#who")).toContainText("tester@example.com");
  await expect(tp.locator('.nav a[data-page="admin"]')).toHaveCount(0); // not the owner
  const channel = { section: "channel", values: { channel: "Quota Tests", handle: "", niche: "Tech", audience: "Developers", description: "Short explainers for quota tests." } };
  expect((await tp.request.post("/api/profile", { headers: H, data: channel })).status()).toBe(200);
  expect((await tp.request.post("/api/connections/keys", { headers: H, data: { values: { ANTHROPIC_API_KEY: "sk-ant-api03-quota-user-abcdefghijklmnop" } } })).status()).toBe(200);
  expect((await tp.request.get("/api/admin/users")).status()).toBe(403);
  expect((await tp.request.post("/api/admin/quota/default", { headers: H, data: { defaultDaily: 9 } })).status()).toBe(403);

  await page.goto("/dashboard/admin");
  const row = page.locator('#admin-users tr[data-user="tester@example.com"]');
  await expect(row.locator(".limit")).toHaveText("1 a day");
  await row.getByLabel("Own limit for tester@example.com (empty: the default)").fill("0");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#admin-msg")).toHaveText("tester@example.com: 0 a day");
  await expect(row.locator(".limit")).toHaveText("0 a day");
  await expect(page.locator("#admin-audit li").first()).toContainText("owner@example.com · tester@example.com · daily: default → 0");
  // E37: the owner sets the tester's AI model (a turned-off one is offered, tagged), then clears it.
  expect((await tp.request.post("/api/admin/overrides", { headers: H, data: { userId: "x", llm: null } })).status()).toBe(403);
  const llm = row.locator('.modelpick[data-field="llm"]');
  await llm.getByLabel("LLM model for tester@example.com").selectOption("openai:gpt-6-luna");
  await llm.getByRole("button", { name: "Set override" }).click();
  await expect(page.locator("#admin-msg")).toContainText("tester@example.com: llm: OpenAI GPT-6 Luna");
  await expect(llm.locator(".source")).toHaveText("🔒 Admin override");
  await expect(page.locator("#admin-audit li").first()).toContainText("owner@example.com · tester@example.com · llm:");
  await llm.getByRole("button", { name: "Clear override" }).click();
  await expect(llm.locator(".source")).not.toHaveText("🔒 Admin override");
  await expect(page.locator("#admin-audit li").first()).toContainText("llm cleared");

  // The tester: a warning banner in English and Hindi, dismissible for the session but always on Create.
  await tp.goto("/dashboard/runs");
  await expect(tp.locator("#quota-banner")).toContainText("Your daily video quota is used up. You can create 0 videos per day. Your quota resets at 12:00 AM IST.");
  await expect(tp.locator('#quota-banner [lang="hi"]')).toContainText("एडमिन");
  await tp.locator("#quota-dismiss").click();
  await expect(tp.locator("#quota-banner")).toHaveCount(0);
  await tp.goto("/dashboard/create");
  await expect(tp.locator("#quota-banner")).toBeVisible();
  await expect(tp.locator("#gen-daily")).toHaveText("0 of 0 videos left today");
  await expect(tp.locator("#gen-go")).toBeDisabled();
  await expect(tp.locator("#gen-go")).toHaveAttribute("title", /quota is used up/);
  // The server says no too, with its code (another tab, a race).
  const refused = await tp.request.post("/api/generate", { headers: H, data: { prompt: "x" } });
  expect(refused.status()).toBe(429);
  expect((await refused.json()).code).toBe("DAILY_QUOTA_EXCEEDED");

  // Back to the default: the banner goes.
  await row.getByLabel("Own limit for tester@example.com (empty: the default)").fill("");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row.locator(".limit")).toHaveText("1 a day");
  await tp.reload();
  await expect(tp.locator("#gen-daily")).toHaveText("1 of 1 videos left today");
  await expect(tp.locator("#quota-banner")).toHaveCount(0);
  await tester.close();
});

test("your videos (E25): each video with its own state; a card opens that video's workflow; filters stay; Retry", async ({ page }) => {
  await page.goto("/dashboard/drafts");
  const list = page.locator("#vlist");
  await expect(list.locator('[data-filter="failed"]')).toHaveText("Failed (1)");
  await list.locator('[data-filter="failed"]').click();
  await expect(page).toHaveURL(/show=failed/);
  const failed = list.locator('.vrow[data-run="2026-12-03"]');
  await expect(failed).toContainText("Why DNS breaks");
  await expect(failed).toContainText("Failed at picking the topic");
  await expect(list.locator(".vrow")).toHaveCount(1);

  // Its own workflow: that run's log, not the latest run's.
  await failed.getByRole("link").click();
  await expect(page).toHaveURL(/\/dashboard\/runs\?run=2026-12-03/);
  await expect(page.locator("#run-of")).toContainText("Why DNS breaks");
  await expect(page.locator("#log")).toContainText("strategy FAILED: Claude is overloaded");
  // Back: the same tab.
  await page.goBack();
  await expect(page).toHaveURL(/show=failed/);
  await expect(page.locator('#vlist [data-filter="failed"]')).toHaveAttribute("aria-selected", "true");

  // Another video's workflow shows only its own data.
  await page.locator('#vlist [data-filter="completed"]').click();
  await page.locator('#vlist .vrow[data-run="2026-12-02"]').getByRole("link").click();
  await expect(page.locator("#run-of")).toContainText("2026-12-02");
  await expect(page.locator("#log")).toContainText("approval: sent e06 v1");
  await expect(page.locator("#log")).not.toContainText("strategy FAILED");

  // Retry goes on with that run.
  await page.goto("/dashboard/drafts?show=failed");
  let asked = "";
  await page.route("**/api/retry?*", async (route) => {
    if (route.request().url().includes("/api/retry/plan")) return route.continue(); // E33: the preview is the real one
    asked = route.request().url();
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ message: "Retrying from strategy" }) });
  });
  // E33: the failed step's reason, "Retry from Topic", and the reuse preview asked before it starts.
  const failedRow = page.locator('#vlist .vrow[data-run="2026-12-03"]');
  await expect(failedRow.locator(".vwhy")).toContainText("Topic failed");
  let question = "";
  page.on("dialog", (d) => void (question = d.message())); // beforeEach accepts every dialog
  await failedRow.getByRole("button", { name: "Retry Why DNS breaks" }).click();
  await expect(page.locator("#vlist-msg")).toHaveText("Retrying from strategy");
  expect(question).toMatch(/Retry "Why DNS breaks" from Topic\?[\s\S]*Reused ✓ \(no new cost\): Web research, Hooks/);
  expect(asked).toContain("run=2026-12-03");
  // ⋯ → Start over asks first (what runs again, no new video from the limit), then starts over.
  await failedRow.getByLabel("More retry options for Why DNS breaks").click();
  await failedRow.getByRole("button", { name: "Start over from the beginning" }).click();
  await expect.poll(() => asked).toContain("mode=restart");
  expect(question).toMatch(/over from the beginning[\s\S]*no new video from your daily limit/);
  await page.screenshot({ path: "test-results/screens/retry-failed-video.png" });
  await page.unroute("**/api/retry?*");
});

test("privacy and terms (E17): public pages, linked from the login page, readable signed out", async ({ page, context }) => {
  await context.clearCookies();
  await page.goto("/dashboard");
  await expect(page.locator("#login")).toBeVisible();
  await page.locator("#login").getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.locator('[data-page="privacy"] h1')).toHaveText("Privacy policy");
  await expect(page.locator('[data-page="privacy"]')).toContainText("stored encrypted");
  // Google's YouTube verification: the YouTube API Services statement, the required links, and Limited Use.
  await expect(page.locator('[data-page="privacy"]')).toContainText("uses YouTube API Services");
  await expect(page.locator('[data-page="privacy"] a[href="https://www.youtube.com/t/terms"]')).toHaveCount(1);
  await expect(page.locator('[data-page="privacy"] a[href="https://policies.google.com/privacy"]')).toHaveCount(1);
  await expect(page.locator('[data-page="privacy"] a[href="https://myaccount.google.com/permissions"]')).toHaveCount(1);
  await expect(page.locator('[data-page="privacy"]')).toContainText("including the Limited Use requirements");
  await expect(page.locator('[data-page="privacy"]')).toContainText("within 7 days");
  await expect(page.locator('[data-page="privacy"]')).toContainText("How we protect your data");
  await expect(page.locator("#legal-draft")).toHaveCount(0); // approved: no draft line
  await page.locator("article").getByRole("link", { name: "Terms", exact: true }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.locator('[data-page="terms"] h1')).toHaveText("Terms of use");
  await expect(page.locator('[data-page="terms"]')).toContainText("including the YouTube Terms of Service");
  await expect(page.locator('[data-page="terms"]')).toContainText("Profile → Delete profile");
  await page.getByRole("link", { name: "Back to Let's Go Social" }).click();
  await expect(page.locator("#hero-h")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/#/privacy"); // an old address still opens the page
  await expect(page).toHaveURL(/\/privacy$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("your own voice (E18): pick Fish Audio, save its key, read the paragraph, clone, then remove it", async ({ page }) => {
  test.setTimeout(90_000); // the recording must be at least 20 s long
  await page.goto("/dashboard/profile"); await openAll(page);
  const engine = page.locator("#a-engine");
  await engine.selectOption("fish");
  // Only Fish's part shows: its model and key; the recorder waits for the choice to be saved.
  await expect(page.locator("#a-fish-model")).toHaveValue("s3-pro-free");
  await expect(page.locator("#a-fish-model option")).toHaveCount(3);
  await expect(page.locator("#a-voice")).toHaveCount(0);
  await expect(page.locator("#a-clone-later")).toBeVisible();
  await page.locator("#a-key").fill("fish-e2e-key-0123456789abcdefgh");
  await page.locator("#a-save").click();
  await expect(page.locator("#a-msg")).toHaveText("Saved: Fish Audio voices your next new video.");
  await expect(page.locator("#a-now")).toHaveText("Free Kokoro voice: record your voice for Fish Audio");
  await expect(page.locator("#a-now")).toHaveText("Free Kokoro voice: record your voice for Fish Audio");

  // The recorder: the paragraph, a consent box, Record / Stop with a timer.
  await expect(page.locator("#a-clone-state")).toContainText("Not cloned yet");
  await expect(page.locator("#a-para")).toContainText("this is my own voice");
  await page.locator("#a-rec").click();
  await expect(page.locator("#a-recording")).toBeVisible();
  await expect(page.locator("#a-time")).toHaveText(/^0:0[2-9]/, { timeout: 10_000 }); // Chrome's fake microphone is recording
  await page.waitForTimeout(5_000);
  await page.locator("#a-stop").click();
  await expect(page.locator("#a-play")).toBeVisible(); // play it back before sending (blob: is allowed by the CSP)
  await expect(page.locator("#a-clone-send")).toBeDisabled();
  await expect(page.locator("#a-clone-why")).toHaveText("Tick the box to confirm it's your own voice");
  await page.locator("#a-consent").check();
  await expect(page.locator("#a-clone-why")).toHaveText(/Keep reading: at least 20 seconds/);

  // Issue #87: the narration language. Hindi shows the Devanagari script in Noto Sans Devanagari; a recording read in
  // English can't be sent while Hindi is picked; switching back allows it again.
  const lang = page.locator("#a-clone-lang");
  await expect(lang).toHaveValue("en-IN");
  await expect(page.locator("#a-read-time")).toContainText("about 40 seconds");
  await lang.selectOption("hi-IN");
  await expect(page.locator("#a-para")).toHaveAttribute("lang", "hi");
  await expect(page.locator("#a-para")).toContainText("नमस्ते");
  await expect(page.locator("#a-para")).toHaveCSS("font-family", /Noto Sans Devanagari/);
  await expect(page.locator("#a-tips")).toContainText("शांत कमरे");
  await expect(page.locator("#a-lang-warn")).toContainText("Your recording is in English. Please re-record using the हिन्दी (Hindi) script");
  await expect(page.locator("#a-clone-why")).toHaveText("Your recording is in English: record again using the हिन्दी (Hindi) script");
  await lang.selectOption("en-IN");
  await expect(page.locator("#a-lang-warn")).toHaveCount(0);
  await expect(page.locator("#a-para")).toHaveAttribute("lang", "en");

  // A full reading.
  await page.locator("#a-rec").click();
  await expect(lang).toBeDisabled(); // no switching while recording
  await expect(page.locator("#a-time")).toHaveText(/^0:2[1-9]/, { timeout: 40_000 });
  await page.locator("#a-stop").click();
  await expect(page.locator("#a-clone-send")).toBeEnabled();
  const sent = page.waitForRequest((r) => r.url().includes("/api/voice/clone"));
  await page.locator("#a-clone-send").click();
  expect((await sent).url()).toContain("lang=en-IN");
  await expect(page.locator("#a-clone-msg")).toHaveText("Your English voice is cloned at Fish Audio: new English videos speak with it");
  await expect(page.locator("#a-clone-state")).toContainText("Cloned on");
  await expect(page.locator("#a-clone-state")).toContainText("· English");
  await expect(lang.locator("option:checked")).toHaveText("English ✓");
  // No Hindi voice yet: the English one speaks Hindi videos until one is recorded, and the recorder is ready for it.
  await lang.selectOption("hi-IN");
  await expect(page.locator("#a-clone-state")).toHaveText("No Hindi voice yet: your English voice speaks Hindi and Hinglish videos until you record one below.");
  await expect(page.locator("#a-rec")).toBeVisible();
  await lang.selectOption("en-IN");
  await expect(page.locator("#a-now")).toHaveText("Your own voice (Fish Audio)");
  // S18.6: the cloned voice can be heard right here.
  await page.locator("#a-play-clone").click();
  await expect(page.locator("#a-play-clone-audio")).toHaveAttribute("src", /^blob:/);

  // Remove deletes it; videos go back to the free voice until it's recorded again.
  await page.locator("#a-clone-remove").click();
  await expect(page.locator("#a-clone-msg")).toHaveText("Your English cloned voice is deleted at Fish Audio");
  await expect(page.locator("#a-clone-state")).toContainText("Not cloned yet");

  // Phone width: nothing scrolls sideways.
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // Back to the start: Google, and the Fish key removed.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator("#a-key-remove").click();
  await expect(page.locator("#a-key")).toHaveValue("");
  await engine.selectOption("google");
  await page.locator("#a-save").click();
  await expect(page.locator("#a-msg")).toHaveText(/Saved: Google/);
});

test("Sarvam's own voices (S18.6): pick one by language, play a sample, save; the cloned voice waits until it's recorded", async ({ page }) => {
  await page.goto("/dashboard/profile"); await openAll(page);
  await page.locator("#a-engine").selectOption("sarvam");
  const en = page.locator("#a-sarvam-voice");
  const hi = page.locator("#a-sarvam-hvoice");
  await expect(en).toHaveValue("shubh_en_narration");
  await expect(hi).toHaveValue("shubh_enhi_ads");
  await expect(en.locator("option")).toHaveCount(63); // 62 voices + "your cloned voice"
  await expect(hi.locator('optgroup[label="Sarvam voices · Hindi–English mix"] option')).toHaveCount(13);
  await expect(en.locator('option[value="clone"]')).toBeDisabled(); // not recorded yet
  await expect(page.locator("#a-sarvam-voice-play")).toBeDisabled(); // samples need the saved key
  await page.locator("#a-key").fill("sarvam-e2e-key-0123456789abcdef");
  await page.locator("#a-save").click();
  await expect(page.locator("#a-msg")).toHaveText("Saved: Sarvam voices your next new video.");
  await expect(page.locator("#a-now")).toHaveText("Sarvam voice Shubh · narration"); // no clone needed
  await expect(page.locator("#a-clone-state")).toContainText("Optional: Sarvam’s own voices above work without it");

  // Try voices before picking: each sample plays from a blob: URL (the CSP allows it).
  await en.selectOption("ritu_en_reels");
  await page.locator("#a-sarvam-voice-play").click();
  await expect(page.locator("#a-sarvam-voice-play-audio")).toHaveAttribute("src", /^blob:/);
  await page.locator("#a-sarvam-hvoice-play").click();
  await expect(page.locator("#a-sarvam-hvoice-play-audio")).toHaveAttribute("src", /^blob:/);
  await page.locator("#a-save").click();
  await expect(page.locator("#a-msg")).toHaveText(/^Saved/);
  await page.reload();
  await openAll(page);
  await expect(page.locator("#a-sarvam-voice")).toHaveValue("ritu_en_reels");
  await expect(page.locator("#a-now")).toHaveText("Sarvam voice Ritu · reels");

  // Phone width: the long voice names don't make the page scroll sideways.
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // Back to the start: Google, and the Sarvam key removed.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator("#a-key-remove").click();
  await expect(page.locator("#a-key")).toHaveValue("");
  await page.locator("#a-engine").selectOption("google");
  await page.locator("#a-save").click();
  await expect(page.locator("#a-msg")).toHaveText(/Saved: Google/);
});

test("just connect YouTube (E19): with the site's app, Connect YouTube alone; your own app under a closed Advanced", async ({ page }) => {
  // The fixture runs without a shared app (the tests above); here /api/state says the site has one and nothing is connected.
  let using: "shared" | "own" = "shared";
  await page.route("**/api/state", async (route) => {
    const res = await route.fetch();
    const s = await res.json();
    s.google = { ...s.google, shared: true, using, own: { oauth: using === "own", apiKey: false } };
    s.connections = { ...s.connections, youtubeLogin: false };
    await route.fulfill({ response: res, json: s });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard/setup"); // S19.9: the YouTube app form is on Set up
  await expect(page.locator("#google-state")).toContainText("No keys needed");
  await expect(page.locator("#keys-yt-connect")).toHaveAttribute("href", "/api/youtube/connect");
  await expect(page.locator("#keys-yt-connect")).toHaveClass(/main/);
  await expect(page.locator("#google-advanced")).not.toHaveAttribute("open", "");
  await expect(page.locator("#g-id")).toBeHidden();
  await page.locator("#google-advanced > summary").click();
  await expect(page.locator("#g-id")).toBeVisible();
  await expect(page.locator("#google-redirect")).toHaveText("http://127.0.0.1:4789/api/youtube/callback");
  await expect(page.locator("#keys-yt-connect")).toHaveCount(1); // one Connect button, not one per section
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // On their own app: Advanced starts open and the line says so.
  using = "own";
  await page.goto("/dashboard/setup");
  await expect(page.locator("#google-advanced")).toHaveAttribute("open", "");
  await expect(page.locator("#google-state")).toHaveText("Your YouTube app is saved: press Connect YouTube");
});

test("video templates (E23): category, gallery, detail, default saved; Create uses the default (#91); draft label", async ({ page }) => {
  await page.goto("/dashboard/profile"); await openAll(page);
  const box = page.locator("#vtpl");
  await expect(box.locator("#tpl-note")).toHaveText("Applies to new videos. Existing videos won't change.");
  await expect(box.locator("#tpl-current")).toContainText("Classic Explainer (the default)");
  // Searchable in Hindi too.
  await box.locator("#tpl-cat-search").fill("रहस्य");
  await expect(box.locator("#tpl-cat option")).toHaveCount(2);
  await box.locator("#tpl-cat").selectOption("horror");
  await expect(box.locator("#tpl-count")).toHaveText("8 styles for Horror & Mystery");
  await expect(box.locator("#tpl-msg")).toHaveText("Saved.");
  const card = box.locator('.tcard[data-template="dark-cinematic-narration"]');
  await expect(card).toContainText("Popular");
  await expect(card).toContainText("9:16");
  await expect(box.locator('.tcard[data-template="anime-horror"]')).toContainText("Coming soon");
  // Detail view → Use this template.
  await card.getByRole("button").click();
  await expect(box.locator("#tpl-detail")).toContainText("What it controls");
  await expect(box.locator("#tpl-detail")).toContainText("Music: tense");
  await box.locator("#tpl-use").click();
  await expect(box.locator("#tpl-msg")).toHaveText("Saved: Dark Cinematic Narration applies to new videos.");
  await expect(card).toHaveClass(/\bon\b/);
  await expect(box.locator("#tpl-current")).toHaveText("In use: Dark Cinematic Narration");
  // A coming-soon template can't be used.
  await box.locator('.tcard[data-template="anime-horror"]').getByRole("button").click();
  await expect(box.locator("#tpl-use")).toBeDisabled();

  // Create (#91): the saved default shows and goes with the video; no per-video picker.
  await page.goto("/dashboard/create");
  await expect(page.locator("#gen-tpl-name")).toHaveText("Dark Cinematic Narration");
  await expect(page.locator("#gen-tpl-change")).toHaveCount(0);
  let sent: unknown = null;
  await page.route("**/api/generate", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ message: "ok", queued: 1 }) });
  });
  await page.locator("#gen-prompt").fill("Octopus facts");
  await page.locator("#gen-go").click();
  await expect.poll(() => sent).toEqual({ prompt: "Octopus facts" });
  await page.unroute("**/api/generate");

  // The draft card says which template made it.
  await page.goto("/dashboard/drafts?show=all");
  await expect(page.locator(".tpl-label").first()).toBeVisible();
  await expect(page.getByText("Dark Cinematic Narration").first()).toBeVisible();
});

test("monetization safety (E28): angle on Create, review the script, safety badge and checklist, channel health, guide", async ({ page }) => {
  // Create: your angle goes with the video; many videos a day gets the warning.
  await page.goto("/dashboard/create");
  await expect(page.locator("#gen-angle")).toBeVisible();
  let sent: Record<string, unknown> = {};
  await page.route("**/api/generate", async (route) => {
    sent = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ message: "Waiting in line (1st)", queued: 1 }) });
  });
  await page.locator("#gen-prompt").fill("Why passwords leak");
  await page.locator("#gen-angle").fill("I reused one password for years");
  await page.locator("#gen-go").click();
  await expect(page.locator("#gen-msg")).toContainText("Waiting in line");
  expect(sent.angle).toBe("I reused one password for years");
  await page.unroute("**/api/generate");

  // #92: Video settings has no script review toggle.
  await page.goto("/dashboard/profile"); await openAll(page);
  await expect(page.locator("#vset")).toBeVisible();
  await expect(page.locator("#set-review")).toHaveCount(0);

  // Your videos: the waiting one, with Review script.
  await page.goto("/dashboard/drafts?show=making");
  const row = page.locator('#vlist .vrow[data-run="2026-12-03-2"]');
  await expect(row).toContainText("Waiting for your script review");
  await expect(row.locator(".tag.safety")).toHaveAttribute("data-verdict", "review");
  await row.getByRole("link", { name: "Review script" }).click();
  await expect(page).toHaveURL(/run=2026-12-03-2/);
  await expect(page.locator("#review")).toBeVisible();
  await expect(page.locator("#run-angle")).toContainText("I reused one password for years");
  await expect(page.locator("#run-safety .safety-list")).toContainText("The title may read as clickbait");
  await expect(page.locator("#run-safety .safety-list")).toContainText("Fix: Make sure the video delivers");
  await expect(page.locator("#review-approve")).toHaveText("Approve script");
  await page.locator("#review-text").fill("Why do passwords leak?\nSites store them badly, I learned the hard way.\nSo use a password manager.");
  await expect(page.locator("#review-approve")).toHaveText("Approve with 1 changed line");
  let body: unknown = null;
  await page.route("**/api/review?*", async (route) => {
    body = route.request().postDataJSON();
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ message: "Approved with your changes: fact-checking them, then making the video" }) });
  });
  await page.locator("#review-approve").click();
  await expect(page.locator("#review-msg")).toContainText("Approved with your changes");
  expect((body as { lines: string[] }).lines[1]).toBe("Sites store them badly, I learned the hard way.");
  await page.unroute("**/api/review?*");

  // Draft card: the badge, and the checklist with the guidance line.
  await page.goto("/dashboard/drafts?ep=e06");
  const card = page.locator("#safety-e06");
  await expect(card.locator(".tag.safety")).toContainText("Safe");
  await card.getByRole("button", { name: "Checklist" }).click();
  await expect(card).toContainText("No angle of your own");
  await expect(card).toContainText("YouTube decides monetization");

  // Analytics: channel health.
  await page.goto("/dashboard/analytics");
  await expect(page.locator("#health")).toContainText("Channel health");
  await expect(page.locator("#h-human")).toBeVisible();

  // The guide, in English and Hindi, with YouTube's own pages.
  await page.locator('#health a[href="/dashboard/guide"]').click();
  await expect(page.locator("#guide h1")).toHaveText("Monetization guide");
  await expect(page.locator("#guide-note")).toContainText("YouTube reviews channels");
  await page.locator("#guide-hi").click();
  await expect(page.locator("#guide h1")).toHaveText("मॉनेटाइज़ेशन गाइड");
  await expect(page.locator('#guide-links a[href*="answer/14328491"]')).toBeVisible();

  // Template gallery: the extra-care tip on a sensitive category (Profile → Video templates, #91).
  await page.goto("/dashboard/profile"); await openAll(page);
  await page.locator("#vtpl #tpl-cat").selectOption("finance");
  await expect(page.locator("#vtpl #tpl-care")).toContainText("needs extra care");
});

test("recording studio (E32): menu entry, how it works, file checks, upload with progress, your recordings", async ({ page }) => {
  await page.route("**/api/recording/limits", (r) =>
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ maxMb: 1, maxMinutes: 10, types: ["video/mp4", "audio/mpeg", "audio/wav"], ready: true }) }),
  );
  await page.goto("/dashboard/runs");
  await page.locator('nav a[href="/dashboard/studio"]').first().click();
  await expect(page).toHaveURL(/\/dashboard\/studio$/);
  await expect(page.locator("h1")).toHaveText("Recording Studio");
  await expect(page.locator("#studio-how li")).toHaveCount(3);
  await expect(page.locator("#studio-limits")).toContainText("up to 1 MB and 10 minutes");
  await expect(page.locator("#studio-go")).toBeDisabled();

  // The file check before anything is sent: the type, then the size.
  await page.locator("#studio-file").setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });
  await expect(page.locator("#studio-msg")).toContainText("MP4, MOV or WebM");
  await page.locator("#studio-file").setInputFiles({ name: "big.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(1_200_000) });
  await expect(page.locator("#studio-msg")).toContainText("the limit is 1 MB");
  await expect(page.locator("#studio-go")).toBeDisabled();

  let url = "";
  let type = "";
  await page.route("**/api/recording/upload?*", async (r) => {
    url = r.request().url();
    type = r.request().headers()["content-type"] ?? "";
    await r.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ message: 'Uploaded (0.1 MB). Transcribing "My talk", then animating it' }) });
  });
  await page.locator("#studio-file").setInputFiles({ name: "My talk.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(100_000) });
  await expect(page.locator("#studio-drop")).toContainText("My talk.mp4");
  await page.locator("#studio-lang").selectOption("hi");
  await page.locator("#studio-style").selectOption("energetic");
  await page.locator("#studio-go").click();
  await expect(page.locator("#studio-msg")).toContainText('Transcribing "My talk"');
  const sent = new URL(url).searchParams;
  expect([sent.get("lang"), sent.get("name"), sent.get("style")]).toEqual(["hi", "My talk", "energetic"]);
  expect(type).toBe("video/mp4");

  // Your recordings: only Recording Studio videos, with their stage.
  await page.route("**/api/videos", (r) =>
    r.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        videos: [
          { runId: "2026-12-10-3", episode: null, title: "My talk", layout: "reel", startedAt: "2026-12-10T10:00:00Z", state: "making", stage: "Transcribing your recording…", step: "transcribe", progress: 0, draft: null, costUsd: 0, source: "recording" },
          { runId: "2026-12-10-2", episode: "e09", title: "A normal video", layout: "reel", startedAt: "2026-12-10T09:00:00Z", state: "completed", stage: null, step: null, progress: 100, draft: "waiting", costUsd: 0.5 },
        ],
        counts: { all: 2, making: 1, completed: 1, failed: 0 },
      }),
    }),
  );
  await page.reload();
  await expect(page.locator("#studio-list .vrow")).toHaveCount(1);
  await expect(page.locator('#studio-list .vrow[data-run="2026-12-10-3"]')).toContainText("Transcribing your recording");
});

test("download pack (E34, issue #46): a finished video's file, thumbnail and YouTube/Instagram text, with counters, copy and edits", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.emulateMedia({ reducedMotion: "reduce" }); // screenshots without the sheet's opening animation
  await page.goto("/dashboard/drafts?date=2026-12-04");
  const card = page.locator('.dcard[data-ep="e07"]');
  await card.getByRole("button", { name: "Download What Is a RAG Pipeline?" }).click();
  const panel = page.locator("#dl-panel");
  await expect(panel.getByRole("heading", { name: "Download & Publish Manually" })).toBeVisible();
  await expect(panel.locator("#dl-file")).toContainText("1080×1920 · 58 s");
  // YouTube: the video's own text with hashtags at the end of the description, and live counters.
  await expect(panel.locator("#dl-title")).toHaveValue("What Is a RAG Pipeline?");
  await expect(panel.locator("#dl-description")).toHaveValue(/Line two\.\n\n#shorts #ai$/);
  await expect(panel.locator('[data-field="title"] .dlcount')).toHaveText("23 / 100 characters");
  await panel.getByRole("button", { name: "Copy tags" }).click();
  await expect(panel.getByRole("button", { name: "Copy tags" })).toHaveText("Copied ✓");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("rag");
  // Instagram: caption and hashtags (never #shorts).
  await panel.getByRole("tab", { name: "Instagram" }).click();
  await expect(panel.locator("#dl-caption")).toHaveValue(/^Your AI bot can't read your docs\. Or can it\?/);
  await expect(panel.locator("#dl-hashtags")).toHaveValue("#ai");
  await panel.getByRole("button", { name: "Copy hashtags" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("#ai");
  // An edit over the limit can't be saved; within it, it's saved for the next download.
  await panel.getByRole("tab", { name: "YouTube" }).click();
  await panel.locator("#dl-title").fill("x".repeat(101));
  await expect(panel.locator('[data-field="title"] .dlcount')).toHaveClass(/over/);
  await expect(panel.locator("#dl-save")).toBeDisabled();
  await panel.locator("#dl-title").fill("RAG in one minute");
  await panel.locator("#dl-save").click();
  await expect(panel.locator("#dl-msg")).toHaveText("Saved: the next download uses it");
  // The video downloads named after the video.
  const [file] = await Promise.all([page.waitForEvent("download"), panel.locator("#dl-video").click()]);
  expect(file.suggestedFilename()).toBe("what-is-a-rag-pipeline_9x16.mp4");
  expect((await (await file.createReadStream()).toArray()).reduce((n, c: Buffer) => n + c.length, 0)).toBe(2048);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(card.locator(".dl-badge")).toHaveText("Downloaded");
  await page.screenshot({ path: "test-results/screens/download-drafts-desktop.png" });
  // A phone: the panel is a bottom sheet and nothing scrolls sideways.
  await page.setViewportSize({ width: 360, height: 780 });
  await card.getByRole("button", { name: "Download What Is a RAG Pipeline?" }).click();
  await expect(panel.locator("#dl-title")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/screens/download-panel-phone.png" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(panel.locator("#dl-title")).toBeVisible();
  await page.screenshot({ path: "test-results/screens/download-panel-desktop.png" });
});

test("platform picker (E35): /dashboard asks where to grow; Shorts opens the studio; the logo comes back", async ({ page }) => {
  await page.goto("/dashboard/home"); // (the studio opened in beforeEach, so "/dashboard" would reopen it)
  await expect(page.locator("#picker h1")).toHaveText("Where do you want to grow today?");
  await expect(page.locator("#pick-shorts")).toContainText("Shorts & Reels");
  await expect(page.locator("#pick-shorts-stats")).toContainText("this month");
  await expect(page.locator("#pick-linkedin")).toContainText("Set up LinkedIn");
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await page.locator("#pick-shorts").click();
  await expect(page).toHaveURL(/\/dashboard\/runs$/);
  await expect(page.locator("#crumbs")).toBeVisible();
  await page.locator("#to-home").click();
  await expect(page).toHaveURL(/\/dashboard\/home$/);
  await expect(page.locator("#picker")).toBeVisible();
});

test("LinkedIn workspace (E35): its own menu and name, the switch goes to the picker, and /dashboard reopens it", async ({ page }) => {
  await page.goto("/dashboard/home");
  await page.locator("#pick-linkedin").click();
  await expect(page).toHaveURL(/\/dashboard\/li-setup$/);
  await page.goto("/dashboard/li-calendar");
  await expect(page.locator("#ws-name")).toHaveText("LinkedIn");
  await expect(page.locator("#sidenav a")).toHaveText(["Posts", "Drafts", "Profile & voice", "Post types & rhythm"]);
  await expect(page.locator("#crumbs")).toContainText("LinkedIn");
  await expect(page).toHaveTitle(/Posts · LinkedIn/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard\/li-calendar$/); // the last workspace
  await page.locator("#ws-switch").click();
  await expect(page.locator("#picker")).toBeVisible();
  await page.locator("#pick-shorts").click();
  await expect(page.locator("#ws-name")).toHaveText("Shorts & Reels");
  await expect(page.locator("#sidenav")).toContainText("Create videos");
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard\/runs$/);
});

test("LinkedIn workspace on a phone (E35): four tabs and Switch", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto("/dashboard/li-drafts");
  await expect(page.locator("#tabbar a[data-tab]")).toHaveText(["Posts", "Drafts", "Profile", "Rhythm"]);
  await expect(page.locator('#tabbar [data-tab="li-drafts"]')).toHaveAttribute("aria-current", "page");
  await page.locator("#tab-switch").click();
  await expect(page.locator("#picker")).toBeVisible();
});

test("LinkedIn setup (S36.1): the profile PDF is read and the next step opens; a wrong file is refused first", async ({ page }) => {
  await page.goto("/dashboard/li-setup");
  await expect(page.locator("#li-steps [aria-current=step]")).toContainText("Your profile");
  await page.locator("#li-pdf").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hi") });
  await expect(page.locator("#li-msg")).toHaveText("Choose the PDF LinkedIn made (Profile.pdf)");
  await page.locator("#li-pdf").setInputFiles({ name: "Profile.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\n%fake profile\n") });
  await expect(page).toHaveURL(/\/dashboard\/li-profile\?setup=1$/);
  const profile = await (await page.request.get("/api/linkedin/profile")).json();
  expect([profile.source, profile.step, profile.captured.company]).toEqual(["pdf", "review", "Go-Social"]);
});

test("LinkedIn setup (S36.1): a few typed lines work instead of the PDF", async ({ page }) => {
  await page.goto("/dashboard/li-setup");
  await expect(page.locator("#li-typed-go")).toBeDisabled();
  await page.locator("#li-typed").fill("I'm an engineering lead in Pune. I build AI video tools and moved our pipeline to one VM.");
  await page.locator("#li-typed-go").click();
  await expect(page).toHaveURL(/\/dashboard\/li-profile\?setup=1$/);
});

test("LinkedIn review (S36.2): what the AI captured is editable; expertise, pillars and voice save and setup moves on", async ({ page }) => {
  await page.goto("/dashboard/li-setup");
  await page.locator("#li-pdf").setInputFiles({ name: "Profile.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\n") });
  await expect(page.locator("#li-steps [aria-current=step]")).toContainText("Review");
  await expect(page.locator("#li-company")).toHaveValue("Go-Social");
  await page.locator("#li-role").fill("CTO");
  await page.locator('#li-expertise button[aria-label="Remove Node.js"]').click();
  await page.locator("#li-chip").fill("Hiring");
  await page.locator("#li-chip-add").click();
  await expect(page.locator("#li-expertise li")).toHaveText(["System design×", "AI agents×", "Hiring×"]);
  await page.locator("#li-pillar-add").click();
  await page.locator("#li-pillar-3").fill("Founder diaries");
  await page.getByLabel("Hinglish").check();
  await page.locator("#li-audience").fill("Founders in India");
  await page.locator("#li-save").click();
  await expect(page).toHaveURL(/\/dashboard\/li-rhythm\?setup=1$/);
  const p = await (await page.request.get("/api/linkedin/profile")).json();
  expect([p.step, p.captured.role, p.expertise, p.pillars.length, p.voice.language, p.voice.audience]).toEqual(["types", "CTO", ["System design", "AI agents", "Hiring"], 4, "hinglish", "Founders in India"]);
});

test("LinkedIn post types and rhythm (S36.4): types, days, times and how to be told save, and setup ends on the calendar", async ({ page }) => {
  await page.goto("/dashboard/li-rhythm?setup=1");
  await expect(page.locator("#li-steps [aria-current=step]")).toContainText("Post types");
  await page.locator('[data-type="poll"] input').check();
  await page.locator('[data-type="image"] input').uncheck();
  await page.locator('[data-type="image-only"] input').uncheck();
  await page.locator("#li-days").getByLabel("Tue").check();
  await expect(page.locator("#li-daycount")).toHaveText("4 posts a week. 3 to 5 is a good start.");
  await page.locator("#li-draftby").fill("21:00");
  await page.locator("#li-ask-on").check();
  await page.locator("#li-remind").getByLabel("Next morning").check();
  await page.locator("#li-save").click();
  await expect(page).toHaveURL(/\/dashboard\/li-calendar$/);
  const p = await (await page.request.get("/api/linkedin/profile")).json();
  expect([p.step, p.postTypes, p.rhythm.days, p.rhythm.draftBy, p.rhythm.askAt, p.rhythm.remind, p.rhythm.notify.email]).toEqual(["done", ["text", "poll"], [0, 1, 2, 4], "21:00", "09:00", "morning", true]);
});

/** E44: a new idea from Posts → New post; returns its card. */
async function liIdea(page: Page, day: string, type: string, about: string, thoughts = "") {
  await page.goto("/dashboard/li-calendar");
  await page.locator("#li-add").click();
  await page.locator("#li-idea-day").fill(day);
  await page.locator("#li-idea-type").selectOption(type);
  await page.locator("#li-idea-about").fill(about);
  if (thoughts) await page.locator("#li-idea-thoughts").fill(thoughts);
  await page.locator("#li-idea-save").click();
  const card = page.locator("#li-posts > li").filter({ hasText: about });
  await expect(card).toHaveCount(1);
  return card;
}
/** E44: an idea drafted by the AI (Draft it now on its details); returns the post id. */
async function liDrafted(page: Page, day: string, type: string, about: string): Promise<string> {
  const card = await liIdea(page, day, type, about);
  const id = (await card.getAttribute("data-post"))!;
  await card.locator(".licardlink").click();
  await page.locator("#li-post-edit").click();
  await page.locator("#li-idea-draft").click();
  await expect(page.locator("#li-post-status")).toContainText("Pending approval");
  return id;
}
/** Deletes every LinkedIn post (the fixture keeps them between tests). */
async function liClear(page: Page) {
  await page.evaluate(async () => {
    const h = { "content-type": "application/json", "x-shorts-dashboard": "1" };
    const { posts } = await (await fetch("/api/linkedin/posts")).json();
    for (const p of posts) await fetch("/api/linkedin/posts/delete", { method: "POST", headers: h, body: JSON.stringify({ id: p.id }) });
  });
}

test("LinkedIn posts (E44, #146–#148): cards newest first with status and picture, filters, the details with cost and history, edit and delete", async ({ page }) => {
  await page.goto("/dashboard/li-calendar");
  await page.evaluate(async () => {
    const p = await (await fetch("/api/linkedin/profile")).json();
    const types = [...new Set([...p.postTypes, "image"])];
    await fetch("/api/linkedin/settings", { method: "POST", headers: { "content-type": "application/json", "x-shorts-dashboard": "1" }, body: JSON.stringify({ postTypes: types, rhythm: p.rhythm }) });
  });
  await page.reload();
  await expect(page.locator('[data-page="li-calendar"] h1')).toHaveText("Posts");
  await page.locator("#li-add").click();
  await page.locator("#li-idea-day").fill("2026-12-14");
  await expect(page.locator("#li-idea h2")).toHaveText("Add a post for Mon 14 Dec");
  await page.locator("#li-idea-cancel").click();
  const first = await liIdea(page, "2026-12-14", "text", "Why we moved our video pipeline to one VM", "Rendering memory was the hard part #DevOps");
  await expect(first.locator(".listatus")).toHaveText("○ Idea");
  await expect(first.locator(".linoimg")).toHaveAccessibleName("Text only: no picture"); // a placeholder, not a broken image
  await liIdea(page, "2026-12-16", "image", "One VM, every job");
  await expect(page.locator("#li-posts > li .licardtitle")).toHaveText(["One VM, every job", "Why we moved our video pipeline to one VM"]); // newest first
  await expect(page.locator("#li-filter-all")).toContainText("All 2");
  await expect(page.locator("#li-filter-idea")).toContainText("Idea 2");
  await page.locator("#li-filter-review").click();
  await expect(page).toHaveURL(/li-calendar\?status=review$/);
  await expect(page.locator("#li-empty")).toHaveText("No posts are pending approval right now.");
  await page.locator("#li-filter-all").click();
  // The details: an idea, then Draft it now → Pending approval, with the picture, cost per step and history.
  await page.locator("#li-posts > li").filter({ hasText: "One VM, every job" }).locator(".licardlink").click();
  await expect(page).toHaveURL(/li-post\?id=[0-9a-f]{16}$/);
  await expect(page.locator("#li-post-title")).toHaveText("One VM, every job");
  await expect(page.locator("#li-post-type")).toHaveText("Image + text");
  await expect(page.locator("#li-post-total")).toHaveText("$0.00");
  await expect(page.locator("#li-meta-approved")).toHaveText("Not yet");
  await page.locator("#li-post-edit").click();
  await page.locator("#li-idea-draft").click();
  await expect(page.locator("#li-post-status")).toHaveText("● Pending approval");
  await expect(page.locator("#li-post-text")).toContainText("We moved our whole video pipeline to one VM");
  await expect(page.locator("#li-post-image")).toHaveJSProperty("tagName", "IMG");
  await expect(page.locator("#li-post-cost tbody tr")).toHaveText([/Text · Draft \(fixture-writer\)\s*\$0\.0123/, /Image · Picture \(fixture-image\)\s*\$0\.0390/]);
  await expect(page.locator("#li-post-total")).toHaveText("$0.0513");
  await expect(page.locator("#li-post-history li b")).toHaveText(["Idea", "In progress", "Pending approval"]);
  await expect(page.locator("#li-meta-model")).toHaveText("fixture-writer, fixture-image");
  await expect(page.locator("#li-post-meta")).not.toContainText(/[0-9a-f]{16}/); // no internal ids
  await expect(page.locator("#li-post-review")).toHaveAttribute("href", /li-review\?post=/);
  await page.locator("#li-back").click();
  await expect(page).toHaveURL(/\/dashboard\/li-calendar$/);
  await expect(page.locator("#li-posts > li").first().locator(".listatus")).toHaveText("● Pending approval");
  await expect(page.locator("#li-posts > li").first().locator("img.lithumb")).toBeVisible();
  // Edit the idea's day and notes from its details; delete from there.
  await first.locator(".licardlink").click();
  await expect(page.locator("#li-meta-notes")).toHaveText("Rendering memory was the hard part #DevOps");
  await page.locator("#li-post-edit").click();
  await page.locator("#li-idea-day").fill("2026-12-18");
  await page.locator("#li-idea-save").click();
  await expect(page.locator(".lisub")).toContainText("Fri 18 Dec");
  await page.locator("#li-post-edit").click();
  await page.locator("#li-idea-delete").click();
  await expect(page).toHaveURL(/\/dashboard\/li-calendar$/);
  await expect(page.locator("#li-posts > li")).toHaveCount(1);
  await liClear(page);
});

test("LinkedIn posts (E44, #147): a draft that fails shows Failed with the reason and Retry", async ({ page }) => {
  const card = await liIdea(page, "2026-12-15", "text", "When the AI is down");
  await card.locator(".licardlink").click();
  await page.locator("#li-post-edit").click();
  await page.locator("#li-idea-draft").click();
  await expect(page.locator("#li-idea-msg")).toContainText("The AI is overloaded right now");
  await page.locator("#li-back").click();
  await expect(card.locator(".listatus")).toHaveText("! Failed");
  await expect(card.locator(".lifail")).toContainText("The AI couldn't write it this time: The AI is overloaded right now");
  await expect(page.locator("#li-filter-failed")).toContainText("Failed 1");
  await card.getByRole("button", { name: "Retry" }).click();
  await expect(card.locator("[role=alert]")).toContainText("The AI is overloaded right now"); // still down: says so
  await card.locator(".licardlink").click();
  await expect(page.locator("#li-post-reason")).toContainText("The AI is overloaded right now");
  await expect(page.locator("#li-post-history li b")).toHaveText(["Idea", "In progress", "Failed", "In progress", "Failed"]);
  await liClear(page);
});

test("LinkedIn posts (E44, #149): a page of 12, Next and Previous, the page in the address and kept from the details; a filter goes to page 1", async ({ page }) => {
  await page.goto("/dashboard/li-calendar");
  await page.evaluate(async () => {
    const h = { "content-type": "application/json", "x-shorts-dashboard": "1" };
    for (let i = 1; i <= 13; i++) await fetch("/api/linkedin/posts", { method: "POST", headers: h, body: JSON.stringify({ day: `2027-01-${String(i).padStart(2, "0")}`, type: "text", about: `Planned post ${i}` }) });
  });
  await page.goto("/dashboard/li-calendar");
  await expect(page.locator("#li-posts > li")).toHaveCount(12);
  await expect(page.locator("#li-page")).toHaveText("Page 1 of 2 · 13 posts");
  await expect(page.locator("#li-page-prev")).toBeDisabled();
  await page.locator("#li-page-next").click();
  await expect(page).toHaveURL(/li-calendar\?page=2$/);
  await expect(page.locator("#li-posts > li")).toHaveCount(1);
  await expect(page.locator("#li-posts .licardtitle")).toHaveText("Planned post 1");
  await page.locator("#li-posts .licardlink").click();
  await expect(page).toHaveURL(/li-post\?id=[0-9a-f]{16}&page=2$/);
  await page.locator("#li-back").click();
  await expect(page).toHaveURL(/li-calendar\?page=2$/);
  await expect(page.locator("#li-page")).toHaveText("Page 2 of 2 · 13 posts");
  await page.locator("#li-filter-idea").click();
  await expect(page).toHaveURL(/li-calendar\?status=idea$/);
  await expect(page.locator("#li-page")).toHaveText("Page 1 of 2 · 13 posts");
  // A delete that empties the last page: the count and page follow.
  await page.goto("/dashboard/li-calendar?page=2");
  await page.locator("#li-posts .licardlink").click();
  await page.locator("#li-post-edit").click();
  await page.locator("#li-idea-delete").click();
  await expect(page).toHaveURL(/li-calendar$/);
  await expect(page.locator("#li-page")).toHaveText("Page 1 of 1 · 12 posts");
  await expect(page.locator("#li-page-next")).toBeDisabled();
  await liClear(page);
});

test("LinkedIn drafts (S36.7): tabs with counts, the menu count, edit and new idea open the calendar, delete empties it", async ({ page }) => {
  await liDrafted(page, "2026-12-14", "text", "Why we moved our video pipeline to one VM");
  await expect(page.locator("#li-drafts-count")).toHaveText("1");
  await page.locator('#sidenav a[data-page="li-drafts"]').click();
  await expect(page.locator("#li-tabs [role=tab]")).toHaveText(["Needs review (1)", "Approved (0)", "On LinkedIn (0)", "All (1)"]);
  const card = page.locator("#li-list .licard");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Mon 14 Dec");
  await expect(card).toContainText("Pending approval");
  await expect(card).toContainText("Your calendar idea");
  await expect(card.locator(".lidtext")).toContainText("We moved our whole video pipeline to one VM");
  await expect(card.getByRole("link", { name: "Review the post for Mon 14 Dec" })).toHaveAttribute("href", /li-review\?post=/);
  await page.locator('[data-tab="approved"]').click();
  await expect(page.locator("#li-empty")).toHaveText("Nothing here. New drafts appear each morning.");
  await page.locator('[data-tab="review"]').click();
  await card.getByRole("link", { name: "Edit the post for Mon 14 Dec" }).click();
  await expect(page.locator("#li-idea h2")).toHaveText("Edit the post for Mon 14 Dec");
  await page.goto("/dashboard/li-drafts");
  await page.locator("#li-new").click();
  await expect(page.locator("#li-idea h2")).toContainText("Add a post for");
  await page.goto("/dashboard/li-drafts");
  await card.getByRole("button", { name: "Delete the post for Mon 14 Dec" }).click();
  await expect(page.locator("#li-empty")).toBeVisible();
  await expect(page.locator("#li-drafts-count")).toHaveCount(0);
});

test("LinkedIn review (S36.8): the preview folds, edit and refine add versions, restore, move, approve, delete", async ({ page }) => {
  await liDrafted(page, "2026-12-14", "text", "Why we moved our video pipeline to one VM");
  await page.locator("#li-post-review").click();
  await expect(page.locator("#li-review-h")).toHaveText("Review your post for Mon 14 Dec");
  await expect(page.locator("#li-status")).toHaveText("Pending approval");
  await expect(page.locator("#li-preview-text")).toContainText("We moved our whole video pipeline to one VM");
  await expect(page.locator("#li-versions li")).toHaveText([/v1 · AI.*Shown now/]);
  // Edit the text: v2.
  await page.locator("#li-edit").click();
  await page.locator("#li-edit-text").fill("My own words.\nLine two\nLine three\nLine four is folded");
  await page.locator("#li-edit-save").click();
  await expect(page.locator("#li-preview-text")).toHaveText("My own words.\nLine two\nLine three…see more");
  await page.locator("#li-seemore").click();
  await expect(page.locator("#li-preview-text")).toContainText("Line four is folded");
  // Refine with a chip: v3.
  await page.locator("#li-refine-chips button", { hasText: "Make it shorter" }).click();
  await expect(page.locator("#li-thoughts")).toHaveValue("Make it shorter");
  await page.locator("#li-refine").click();
  await expect(page.locator("#li-preview-text")).toContainText("Shorter: one VM runs our whole video pipeline");
  await expect(page.locator("#li-versions li")).toHaveText([/v3 · With your thoughts.*Make it shorter.*Shown now/, /v2 · Your edit/, /v1 · AI/]);
  await page.getByRole("button", { name: "Restore v1" }).click();
  await expect(page.locator('#li-versions li[data-n="1"]')).toContainText("Shown now");
  // Move, approve.
  await page.locator("#li-day").fill("2026-12-16");
  await page.locator("#li-move").click();
  await expect(page.locator("#li-review-h")).toHaveText("Review your post for Wed 16 Dec");
  await page.locator("#li-approve").click();
  await expect(page.locator("#li-status")).toHaveText("Approved");
  await expect(page.locator("#li-to-handoff")).toHaveAttribute("href", /li-handoff\?post=/);
  await page.locator("#li-delete").click();
  await expect(page).toHaveURL(/\/dashboard\/li-drafts$/);
  await page.locator('[data-tab="all"]').click();
  await expect(page.locator("#li-empty")).toBeVisible();
});

test("LinkedIn hand-off (S36.10): copy & open LinkedIn, then the post's link marks it On LinkedIn", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const id = await liDrafted(page, "2026-12-14", "text", "Why we moved our video pipeline to one VM");
  await page.goto(`/dashboard/li-handoff?post=${id}`);
  await expect(page.locator("#li-not-approved")).toContainText("Approve it first");
  await page.goto(`/dashboard/li-review?post=${id}`);
  await page.locator("#li-approve").click();
  await page.locator("#li-to-handoff").click();
  await expect(page.locator("#li-handoff-h")).toHaveText("Approved. Now put it on LinkedIn.");
  await expect(page.locator("#li-steps3 li")).toHaveCount(3);
  await expect(page.locator("#li-copy-open")).toHaveAttribute("href", "https://www.linkedin.com/feed/?shareActive=true");
  await expect(page.locator("#li-copy-open")).toHaveAttribute("target", "_blank");
  await page.locator("#li-copy").click();
  await expect(page.locator("#li-copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("We moved our whole video pipeline to one VM");
  await expect(page.locator("#li-post-for-me")).toBeDisabled();
  await page.locator("#li-link").fill("https://example.com/not-linkedin");
  await page.locator("#li-mark-posted").click();
  await expect(page.locator("#li-msg")).toHaveText("Paste the post's linkedin.com link");
  await page.locator("#li-link").fill("https://www.linkedin.com/posts/owner_one-vm-activity-1");
  await page.locator("#li-mark-posted").click();
  await expect(page.locator("#li-handoff-h")).toHaveText("It's on LinkedIn");
  await expect(page.locator("#li-posted-link")).toHaveAttribute("href", "https://www.linkedin.com/posts/owner_one-vm-activity-1");
  await page.goto("/dashboard/li-drafts?tab=posted");
  await expect(page.locator('[data-tab="posted"]')).toHaveText("On LinkedIn (1)");
  await page.locator("#li-list .licard").getByRole("button", { name: /Delete/ }).click();
  await expect(page.locator("#li-empty")).toBeVisible();
});

test("LinkedIn images (S36.11): an Image + text draft comes with its picture; make a new one, use my own photo, download it", async ({ page }) => {
  await page.goto("/dashboard/li-rhythm");
  await page.evaluate(async () => {
    const p = await (await fetch("/api/linkedin/profile")).json();
    const types = [...new Set([...p.postTypes, "image"])];
    await fetch("/api/linkedin/settings", { method: "POST", headers: { "content-type": "application/json", "x-shorts-dashboard": "1" }, body: JSON.stringify({ postTypes: types, rhythm: p.rhythm }) });
  });
  const id = await liDrafted(page, "2026-12-15", "image", "Why we moved our video pipeline to one VM");
  await page.goto(`/dashboard/li-review?post=${id}`);
  const img = page.locator("#li-preview-image");
  await expect(img).toHaveJSProperty("tagName", "IMG");
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(1);
  await expect(page.locator("#li-picture")).toContainText("Drawn by the AI");
  const first = await img.getAttribute("src");
  await page.locator("#li-make-image").click();
  await expect(img).not.toHaveAttribute("src", first!);
  await page.locator("#li-photo").setInputFiles({ name: "me.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
  await expect(page.locator("#li-msg")).toHaveText("Choose a PNG, JPEG or WebP photo");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.locator("#li-photo").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: png });
  await expect(page.locator("#li-picture")).toContainText("Your own photo.");
  await page.locator("#li-approve").click();
  await page.locator("#li-to-handoff").click();
  await expect(page.locator("#li-handoff-image")).toBeVisible();
  await expect(page.locator("#li-download-media")).toHaveAttribute("download", "linkedin-2026-12-15.png");
  const download = page.waitForEvent("download");
  await page.locator("#li-download-media").click();
  expect((await download).suggestedFilename()).toBe("linkedin-2026-12-15.png");
  await page.goto(`/dashboard/li-review?post=${id}`);
  await page.locator("#li-delete").click();
  await expect(page).toHaveURL(/\/dashboard\/li-drafts$/);
});

test("3D Gadget Showcase (E38): the gadget on Create with an image, and the spec review before anything is written", async ({ page }) => {
  // Create: picking the template asks for the gadget; Generate waits for its name; the image uploads first.
  // (#91: the template is the saved default; here the list says it's the showcase, so the test leaves the settings alone.)
  await page.route("**/api/templates", async (route) => {
    const res = await route.fetch();
    const l = await res.json();
    await route.fulfill({ response: res, json: { ...l, selected: { ...l.selected, template: "gadget-3d-showcase" } } });
  });
  await page.goto("/dashboard/create");
  await expect(page.locator("#gen-tpl-name")).toHaveText("3D Gadget Showcase");
  await expect(page.locator("#gen-gadget")).toBeVisible();
  await expect(page.locator("#gen-go")).toBeDisabled();
  await expect(page.locator("#gen-ai")).toBeDisabled();
  await page.route("**/api/gadget/image", (r) => r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "0123456789abcdef.png" }) }));
  await page.locator("#gen-gadget-images").setInputFiles({ name: "front.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) });
  await expect(page.locator("#gen-gadget-list")).toContainText("front.png");
  await page.locator("#gen-gadget-name").fill("Nova X1");
  await page.locator("#gen-gadget-focus").fill("battery");
  let sent: Record<string, unknown> = {};
  await page.route("**/api/generate", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ message: "ok", queued: 1 }) });
  });
  await page.locator("#gen-go").click();
  await expect.poll(() => sent.gadget).toEqual({ name: "Nova X1", focus: "battery", images: ["0123456789abcdef.png"] });
  expect([sent.prompt, sent.template]).toEqual(["Nova X1", undefined]);
  await page.unroute("**/api/generate");

  // The run waits for the spec review: edit, untick, add, then approve the featured specs in order.
  const src = "https://maker.example/nova-x1/specs";
  const specs = [
    { name: "Main camera", value: "200 MP", area: "camera", source: src },
    { name: "Battery", value: "5000 mAh", area: "battery", source: src },
    { name: "Refresh rate", value: "120 Hz", area: "display", source: src },
    { name: "Weight", value: "187 g", area: "body", source: src },
    { name: "Chip", value: "Nova G3", area: "chip", source: src },
    { name: "Charging", value: "65 W", area: "ports", source: src },
    { name: "Price", value: "$799", area: "other", source: src },
  ];
  await page.route("**/api/state*", async (route) => {
    const res = await route.fetch();
    const s = await res.json();
    if (s.run) {
      s.run.current = "specreview";
      s.run.failed = null;
      s.run.gadget = { name: "Nova X1", product: "Nova X1", kind: "phone", found: true, note: "", specs, review: { status: "waiting", at: "2026-12-19T10:00:00Z" } };
    }
    await route.fulfill({ response: res, json: s });
  });
  let review: Record<string, unknown> = {};
  await page.route("**/api/specs/review*", async (route) => {
    review = route.request().postDataJSON();
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ message: "Approved 6 specs: writing the script" }) });
  });
  await page.goto("/dashboard/runs");
  await page.locator('[id="n-specreview"], #m-specreview').first().click();
  await expect(page.locator("#spec-review")).toBeVisible();
  await expect(page.locator("#spec-approve")).toHaveText("Feature 6 specs and go on");
  await page.getByLabel("Spec 2 value").fill("5100 mAh");
  await page.getByLabel("Feature spec 6").uncheck();
  await page.getByLabel("Move spec 2 up").click();
  await expect(page.locator("#spec-approve")).toHaveText("Feature 5 specs and go on");
  await page.locator("#spec-approve").click();
  await expect(page.locator("#spec-msg")).toHaveText("Approved 6 specs: writing the script");
  const featured = review.featured as { name: string; value: string; source: string }[];
  expect(featured.map((f) => `${f.name}: ${f.value}`)).toEqual(["Battery: 5100 mAh", "Main camera: 200 MP", "Refresh rate: 120 Hz", "Weight: 187 g", "Chip: Nova G3"]);
  expect(featured[0]!.source).toBe(src);
});

test("AI Faceless Story (E43): picked in Video templates, its look is saved at once and survives a reload", async ({ page }) => {
  await page.goto("/dashboard/profile"); await openAll(page);
  const box = page.locator("#vtpl");
  await expect(box.locator("#tpl-looks")).toHaveCount(0);
  const save = (body: object) => page.evaluate((b) => fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json", "x-shorts-dashboard": "1" }, body: JSON.stringify(b) }).then((r) => r.status), body);
  expect(await save({ template: "ai-faceless-story" })).toBe(200);
  await page.reload();
  await openAll(page);
  const looks = box.getByRole("group", { name: "The look of the AI pictures" });
  await expect(looks.getByRole("button")).toHaveText(["Dark Tech", "3D Pixar", "Anime", "Comic Book"]);
  await looks.getByRole("button", { name: "Anime" }).click();
  await expect(box.locator("#tpl-msg")).toHaveText("Saved.");
  await page.reload();
  await openAll(page);
  await expect(looks.getByRole("button", { name: "Anime" })).toHaveAttribute("aria-pressed", "true");
  expect(await save({ template: null, visualStyle: "dark_tech" })).toBe(200); // back for the other tests
});

test("video generation (E43): the Video build step shows each picture, its prompt and the cost", async ({ page }) => {
  await page.goto("/dashboard/runs");
  await page.locator("#n-video").click();
  const info = page.locator("#info");
  await expect(info).toContainText("Placeholders (MOCK_IMAGE_GEN): $0.00");
  await expect(info).toContainText("A silver robot in a vast blue archive");
  const pic = info.getByAltText("Picture 1");
  await expect.poll(() => pic.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
});

test("profile accordion: every section starts collapsed with a summary; Expand/Collapse all; a deep link opens one", async ({ page }) => {
  await page.goto("/dashboard/profile");
  for (const id of ["acc-yt", "acc-channel", "acc-video", "acc-audio", "acc-templates"]) {
    await expect(page.locator(`#${id}-head`)).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator(`#${id}-body`)).toBeHidden();
  }
  await expect(page.locator("#acc-video-head .acc-sum")).toContainText("seconds");
  await page.locator("#acc-expand").click();
  await expect(page.locator("#acc-video-head")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#acc-audio-head")).toHaveAttribute("aria-expanded", "true");
  await page.locator("#acc-collapse").click();
  await expect(page.locator("#acc-video-head")).toHaveAttribute("aria-expanded", "false");
  await page.goto("/dashboard/profile?sec=audio");
  await expect(page.locator("#acc-audio-head")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#acc-video-head")).toHaveAttribute("aria-expanded", "false");
});

test("S19.11 Delete profile: a user deletes their own account (typed DELETE, red button); the owner has no such button", async ({ page, context }) => {
  await page.goto("/dashboard/profile");
  await expect(page.locator("#acc-expand")).toBeVisible();
  await expect(page.locator("#delete-profile")).toHaveCount(0); // the owner (the site itself)

  await context.clearCookies();
  await page.goto("/login");
  await page.locator("#login-email").fill("leaver@example.com");
  await page.locator("#b-send-code").click();
  await page.locator("#login-code").fill("123456");
  await page.locator("#b-verify").click();
  await page.locator("#pick-shorts").click();
  await page.goto("/dashboard/profile");
  const zone = page.locator("#delete-profile");
  await expect(zone).toContainText("can't be undone");
  await expect(page.locator("#b-delete-profile")).toBeDisabled();
  await page.locator("#delete-confirm").fill("DELETE");
  await page.locator("#b-delete-profile").click(); // the confirm dialog is accepted (beforeEach)
  await expect(page).toHaveURL(/\/\?deleted=1$/);
  await page.goto("/dashboard/profile");
  await expect(page.locator("#login")).toBeVisible(); // signed out: the session went with the account
});
