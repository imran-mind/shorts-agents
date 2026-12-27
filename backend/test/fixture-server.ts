import { fakeSender, postDue } from "../src/lib/poster.ts";
import { memoryPosts } from "../src/lib/posts.ts";
// The API on fixture data for the dashboard's Playwright tests (frontend/e2e): a temp project folder, fake CLI commands, fake Claude.
// Nothing here touches the real data/, YouTube, Telegram or Claude.
import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDashboard } from "../src/api/server.ts";
import { memoryLinkedIn } from "../src/lib/linkedin.ts";

/** E36: what the fake AI "reads" from any LinkedIn profile PDF. */
const e2eUsers = new Set<string>();
const e2eSent: { userId: string; post: string }[] = [];
const e2eStore = memoryPosts();
const e2ePosts: typeof e2eStore = { ...e2eStore, put: (id, kind, doc, was) => (e2eUsers.add(id), e2eStore.put(id, kind, doc, was)) };
let e2eStates: Record<string, "connected" | "off" | "soon"> = {};
const LI_DRAFT = {
  type: "text",
  about: "Why we moved our video pipeline to one VM",
  text: "We moved our whole video pipeline to one VM last month. Costs fell by half, and nobody noticed the difference.",
  // Kept only on Image + text posts (S36.11), which then get the fake picture below.
  imageBrief: "A whiteboard with one box labelled VM",
  slides: [],
  poll: null,
};
/** S36.11: the fake image AI's picture (a 1×1 PNG); nothing leaves this machine. */
const LI_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const LI_CAPTURE = {
  isProfile: true,
  captured: { name: "Imran Shaikh", headline: "Engineering lead · building AI video tools", role: "Engineering Lead", company: "Go-Social", years: 9, location: "Pune, India", industry: "Software", highlights: ["Moved the video pipeline to one VM", "Led a team of 6 engineers"], about: "Builds AI products for Indian creators." },
  expertise: ["System design", "AI agents", "Node.js"],
  pillars: [{ title: "Lessons from the job", note: "Stories from my roles" }, { title: "AI & tech explained", note: "New tools in plain words" }, { title: "Career advice", note: "For juniors growing into senior roles" }],
};
import { createStore, ROOT } from "../src/lib/store.ts";
import { createAuth, memoryAuthStore, sha256, type Auth } from "../src/lib/auth.ts";
import { createUsers, memoryDirectory } from "../src/lib/users.ts";
import { wav } from "./wav-fixture.ts";
import { loadFeatures, openFeatures, SECTION_IDS, setFeatures, type Features } from "../src/lib/features.ts";

/**
 * E21: the fixture runs with the feature config fully open, so each dashboard test sees every feature. The feature
 * tests (frontend/e2e/features.spec.ts) switch to the site's real features.yml with POST /__e2e/features?mode=real
 * (and &hide=<section>,… to hide more), and back with ?mode=open. Fixture only: never part of the real server.
 */
export function fixtureFeatures(mode: string | null, hide: string[], show: string[] = []): Features {
  const f = mode === "real" ? structuredClone(loadFeatures({ env: {} })) : openFeatures();
  for (const id of hide) if ((SECTION_IDS as readonly string[]).includes(id)) f.sections[id as (typeof SECTION_IDS)[number]] = { visible: false };
  for (const id of show) if ((SECTION_IDS as readonly string[]).includes(id)) f.sections[id as (typeof SECTION_IDS)[number]] = { visible: true };
  return f;
}

export const E2E_PORT = Number(process.env.E2E_PORT ?? 4799);

/** E2E_AUTH=1 (E13): login on, in memory. Codes are always 123456 and nothing is emailed; this session token is
 * already signed in as owner@example.com, so the e2e tests can start signed in. */
export const E2E_SESSION = "e2e-fixture-session-token-0123456789abcdef";
export const E2E_CODE = "123456";
export function fixtureAuth(): Auth {
  const store = memoryAuthStore();
  const now = Date.now();
  void store.putSession({ tokenHash: sha256(E2E_SESSION), email: "owner@example.com", createdAt: new Date(now), expiresAt: new Date(now + 86_400_000), userAgent: "e2e" });
  return createAuth({ store, send: async () => {}, newCode: () => E2E_CODE });
}

// A 1×1 PNG (browsers sniff the type, so it also works as the .jpg cover and sheet).
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

export function makeFixture(): { root: string; store: ReturnType<typeof createStore> } {
  const root = mkdtempSync(join(tmpdir(), "shorts-e2e-"));
  // The owner's config, with the settings the tests change put back to their defaults.
  const cfg = JSON.parse(readFileSync(join(ROOT, "config.json"), "utf8"));
  cfg.ops = { ...cfg.ops, mode: "scheduled", days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], runAt: "09:15", maxPerDay: 3 };
  cfg.archive = { root: "./archive" }; // inside the temp folder, never the real masters
  cfg.language = "english";
  cfg.script = { ...cfg.script, targetSeconds: 55 };
  cfg.video = { ...cfg.video, engine: "google", voice: "en-IN-Chirp3-HD-Fenrir", hinglishVoice: "hi-IN-Chirp3-HD-Fenrir" };
  writeFileSync(join(root, "config.json"), JSON.stringify(cfg, null, 2));
  cpSync(join(ROOT, "prompts"), join(root, "prompts"), { recursive: true });
  const out = join(root, "video", "out");
  mkdirSync(join(out, "review"), { recursive: true });
  writeFileSync(join(out, "e07-rag-pipeline.mp4"), Buffer.alloc(2048, 1));
  writeFileSync(join(out, "e07-cover.jpg"), PIXEL);
  writeFileSync(join(out, "review", "e07.jpg"), PIXEL);
  const pics = join(root, "video", "public", "images"); // E43
  mkdirSync(pics, { recursive: true });
  writeFileSync(join(pics, "e07-01.png"), PIXEL);
  const store = createStore(root, () => new Date("2026-12-04T04:00:00Z"));

  const day3 = (views: number, avp: number) => [{ day: 3, at: "2026-11-30T10:00:00Z", views, averageViewPercentage: avp, likes: Math.round(views / 20), source: "analytics" as const }];
  const verdict = (kind: "hit" | "normal" | "flop", views: number, m: number) => ({ kind, day: 3, views, median: 1000, multiple: m, basis: "day-3 views of my last 4 videos", at: "x" });
  store.channelStats.set({ date: "2026-12-01", median: 900, shorts: [{ id: "old111aaaaa", title: "An earlier Short <b>not bold</b>", views: 850, multiple: 0.94 }] });
  store.posted.set([
    { episode: "e03", title: "Why your API key leaks", youtubeId: "e03aaaaaaaa", postAt: "2026-11-23T13:30:00.000Z", hookType: "Question", style: "neon", stats: day3(950, 70), verdict: verdict("normal", 950, 0.95) },
    { episode: "e04", title: "Decode is not verify", youtubeId: "e04aaaaaaaa", postAt: "2026-11-25T13:30:00.000Z", hookType: "Myth", style: "box-world", stats: day3(3600, 81), verdict: verdict("hit", 3600, 3.6), followedUp: true },
    { episode: "e05", title: "DNS in 50 seconds", youtubeId: "e05aaaaaaaa", postAt: "2026-11-27T13:30:00.000Z", hookType: "List", style: "chapters", stats: day3(400, 38), verdict: verdict("flop", 400, 0.4), followedUp: true },
    { episode: "e06", title: "Your cache is lying", youtubeId: "e06aaaaaaaa", postAt: "2026-12-02T13:30:00.000Z", hookType: "Question", style: "neon", stats: [{ day: 1, at: "x", views: 700, source: "public" }] },
  ]);
  store.lessons.set([{ lesson: "Show the broken result in the first second, before naming any tool.", from: "e05", date: "2026-11-30" }]);
  store.hookBank.set([
    { hook: "Your [tool] says OK. It isn't. Why?", type: "Myth", added: "2026-11-20" },
    { hook: "I forged a token in one edit. Should that work?", type: "Story", source: "OUR HIT", sourceId: "e04aaaaaaaa", topic: "jwt", added: "2026-11-28" },
  ]);
  store.contentMap.set([
    { topic: "what is a RAG pipeline", status: "today", was: "idea", run: "2026-12-04", added: "2026-12-04" },
    { topic: "jwt decode vs verify", status: "remix", proof: "our hit e04", episode: "e04", added: "2026-11-28" },
  ]);

  const run = store.runState("2026-12-04");
  Object.assign(run, {
    episode: "e07",
    outliers: [{ id: "o1", url: "https://www.youtube.com/shorts/o1aaaaaaaaa", title: "RAG explained fast", channel: "Some Channel", views: 120000, multiple: 6.1 }],
    genre: "Software development",
    // S40.2: the web research brief (a javascript: source must never become a link).
    research: {
      mode: "trend", topic: "what is a RAG pipeline", whyNow: "Retrieval is now built into the big chat apps (2026-11).", summary: "RAG lets a model read your documents at question time instead of learning them.",
      facts: [
        { id: "F1", text: "RAG combines a retriever with a text generator.", sourceIds: ["S1"], date: "2020-05", kind: "fact", dated: true },
        { id: "F2", text: "A support bot answers from the help centre it retrieves.", sourceIds: ["S2", "S3"], date: "", kind: "example", dated: false },
      ],
      sources: [
        { id: "S2", url: "https://docs.example.com/rag", title: "RAG guide", publisher: "Example Docs", date: "2026-11", tier: 1 },
        { id: "S1", url: "https://arxiv.org/abs/2005.11401", title: "Retrieval-Augmented Generation", publisher: "arXiv", date: "2020-05", tier: 2 },
        { id: "S3", url: "javascript:alert(2)", title: "bad link", publisher: "Bad", date: "", tier: 4 },
      ],
      timeline: [], angles: [{ id: "A1", title: "The bot that reads first", hook: "Your bot never learned your docs. So how does it know?", why: "every team has one" }],
      myths: [{ myth: "RAG retrains the model.", truth: "It only adds retrieved text to the prompt.", sourceIds: ["S1"] }],
      openQuestions: [], confidence: "medium", fresh: false, dropped: { facts: 1, sources: 2 }, at: "2026-12-04T03:41:00Z",
    },
    hooks: [{ hook: "Your chatbot forgets everything. Here's the fix?", type: "Question" }],
    topic: { topic: "what is a RAG pipeline", fromMap: true, angle: "Show a chatbot failing, then retrieval fixing it", twist: "The model never learns your docs; it reads them each time", why: "proven" },
    script: { slug: "rag-pipeline", title: "What Is a RAG Pipeline?", lines: ["Your [A I|AI] bot can't read your docs. Or can it?", "It looks things up first.", "and that is why your bot"], hook: "Your [tool] can't [x]. Or can it?", hookType: "Question", words: 180 },
    factcheck: { pass: true, rounds: 1, flags: [], sources: [{ url: "https://arxiv.org/abs/2005.11401", supports: "RAG combines retrieval with generation" }, { url: "javascript:alert(1)", supports: "must not become a link" }], rewrites: [] },
    style: "neon",
    video: { episode: "e07", slug: "rag-pipeline", style: "neon", mood: "calm", music: null, duration: 58.2, scenes: ["BigText", "IconPop", "LoopEnd"], sheet: join(out, "review", "e07.jpg"), images: [{ from: 0, to: 1, prompt: "A silver robot in a vast blue archive", file: join(pics, "e07-01.png") }] },
    images: { mock: true, made: 0, usd: 0, reused: [] },
    framecheck: { rounds: [{ round: 1, verdict: "PASS" }] },
    render: { mp4: join(out, "e07-rag-pipeline.mp4"), mb: 0.1, sheet: join(out, "review", "e07.jpg") },
    meta: { title: "What Is a RAG Pipeline?", description: "Line one.\nLine two.", hashtags: ["#shorts", "#ai"], tags: ["rag"], pinnedComment: "Would you trust it?", cover: join(out, "e07-cover.jpg"), coverLine: 1 },
    approval: { episode: "e07", version: 1, status: "asked", channel: "local", askedAt: "2026-12-04T04:00:00Z", history: [{ version: 1, status: "asked", at: "2026-12-04T04:00:00Z" }] },
  });
  run.done.push("research", "hooks", "strategy", "script", "factcheck", "style", "video", "framecheck", "cover");
  run.note("cover: What Is a RAG Pipeline?");
  run.note("approval: waiting: e07 v1 is waiting for your decision");
  run.costUsd = 1.0612;
  run.timing = { research: { started: "2026-12-04T03:40:00Z", ms: 60_000 }, video: { started: "2026-12-04T03:45:00Z", ms: 720_000 }, cover: { started: "2026-12-04T03:57:00Z", ms: 20_000 }, publish: { started: "x", ms: 5_000 } };
  run.save();
  store.runState("2026-12-01").save(); // an older, empty run for the picker
  // E25: a video that failed at the strategy step (Video drafts → Your videos → Failed, and its own workflow).
  const failed = store.runState("2026-12-03");
  Object.assign(failed, { done: ["research", "hooks"], failed: "strategy", requestedTopic: "Why DNS breaks", startedAt: "2026-12-03T04:00:00Z", log: ["09:30:00 research: 3 outliers", "09:31:00 strategy FAILED: Claude is overloaded"] });
  failed.save();
  // E28: a video waiting for the creator's script review (Your videos → Review script; the e2e test approves it).
  const waiting = store.runState("2026-12-03-2");
  Object.assign(waiting, {
    done: ["research", "hooks", "strategy", "script", "factcheck", "safety"],
    current: "review",
    requestedTopic: "Why passwords leak",
    startedAt: "2026-12-03T06:00:00Z",
    angle: "I reused one password for years",
    reviewScript: true,
    topic: { topic: "Why passwords leak" },
    script: { slug: "password-leaks", title: "Why passwords leak", lines: ["Why do passwords leak?", "Sites store them badly.", "So use a password manager."], words: 13 },
    review: { status: "waiting", at: "2026-12-03T06:10:00Z" },
    safety: {
      verdict: "review", at: "2026-12-03T06:09:00Z",
      factors: [
        { id: "originality", level: "ok", text: "Original: unlike your recent videos (12/100)" },
        { id: "angle", level: "ok", text: "Built around your own angle" },
        { id: "review", level: "ok", text: "You approve the finished video before it's posted" },
        { id: "clickbait", level: "warn", text: "The title may read as clickbait", fix: "Make sure the video delivers exactly what the title promises." },
        { id: "disclosure", level: "ok", text: "AI disclosure will be applied" },
      ],
      similarity: { score: 12, closest: null, similarCount: 0, repeats: [] },
      disclosure: { required: true, reasons: ["the narration is an AI voice (kokoro)"] },
      classification: { sensitive: "none", givesAdvice: false, distressing: false, clickbait: true, notes: [] },
      ai: { voice: "synthetic", voiceEngine: "kokoro", visuals: "animated", music: "library", script: "ai-assisted" },
    },
    log: ["11:40:00 safety: Review (similarity 12/100; disclosure on)"],
  });
  waiting.save();
  // Video drafts: an older finished video, approved and already private on YouTube.
  const older = store.runState("2026-12-02");
  Object.assign(older, {
    episode: "e06",
    layout: "desktop", // E22: a 16:9 video (the drafts test checks its badge)
    costUsd: 0.82,
    // E23: written with Gemini, and the fact check fell back to Claude (the drafts test reads the breakdown).
    writer: { provider: "gemini", model: "gemini-3.5-flash-lite" },
    // E23: made with a template (the draft card shows its name).
    template: { id: "dark-cinematic-narration", version: 1, name: "Dark Cinematic Narration", category: "horror", from: "default", config: {} },
    // E28: its Monetization Safety check (the draft card's badge and checklist).
    safety: {
      verdict: "safe", at: "2026-12-02T10:00:00Z",
      factors: [
        { id: "originality", level: "ok", text: "Original: unlike your recent videos (8/100)" },
        { id: "angle", level: "warn", text: "No angle of your own", fix: "Add “Your angle” on Create: an opinion, experience or story." },
        { id: "review", level: "ok", text: "You reviewed the script" },
        { id: "disclosure", level: "ok", text: "AI disclosure will be applied" },
      ],
      similarity: { score: 8, closest: null, similarCount: 0, repeats: [] },
      disclosure: { required: true, reasons: ["the narration is an AI voice (kokoro)"] },
      classification: null,
      ai: { voice: "synthetic", voiceEngine: "kokoro", visuals: "animated", music: "library", script: "ai-assisted" },
    },
    costs: [
      { step: "research", usd: 0.02, ms: 1000, provider: "gemini", model: "gemini-3.5-flash-lite" },
      { step: "script", usd: 0.004, ms: 1000, provider: "gemini", model: "gemini-3.5-flash-lite" },
      { step: "factcheck", usd: 0.05, ms: 1000, model: "haiku", fallback: true },
      { step: "video", usd: 0.74, ms: 1000, model: "sonnet" },
    ],
    log: ["22:20:06 research: my normal 222 views", "22:33:29 cover: \"Your cache is lying\"", "22:33:35 approval: sent e06 v1"],
    video: { duration: 49.6 },
    render: { mp4: join(out, "e07-rag-pipeline.mp4") },
    meta: { title: "Your cache is lying", cover: join(out, "e07-cover.jpg") },
    approval: { episode: "e06", version: 2, status: "approved", channel: "local", by: "dashboard", history: [] },
    draft: { youtubeId: "e06privatey", at: "2026-12-03T05:00:00Z", thumbnail: true },
  });
  older.save();
  // …and one in November that waits for a decision (the drafts test approves it).
  const nov = store.runState("2026-11-28");
  Object.assign(nov, {
    episode: "e08",
    costUsd: 0.5,
    render: { mp4: join(out, "e07-rag-pipeline.mp4") },
    meta: { title: "GPUs love matrices" },
    approval: { episode: "e08", version: 1, status: "asked", channel: "local", history: [] },
  });
  nov.save();
  const nov2 = store.runState("2026-11-28-2");
  Object.assign(nov2, {
    episode: "e09",
    costUsd: 0.4,
    render: { mp4: join(out, "e07-rag-pipeline.mp4") },
    meta: { title: "Ports are doors" },
    approval: { episode: "e09", version: 1, status: "asked", channel: "local", history: [] },
  });
  nov2.save();
  return { root, store };
}

// Run directly: serve the fixture until killed (Playwright's webServer).
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll("\\", "/").split("/").pop() ?? "")) {
  const { root, store } = makeFixture();
  // Fake CLI: `run` writes pipeline-like output to its log over ~2.5 s, so the terminal has something to stream.
  const RUN_OUTPUT = [
    "Run 2026-12-04-2",
    "> research",
    '  🔎 YouTube search "ai model explained"',
    '  ★ outlier "What is an AI model" 94k views (11.6×)',
    "  research: 3 outliers from 12 channels",
    "> hooks",
    "  hooks: 2 new hooks",
    "> strategy",
    "  strategy: What is an AI model (your topic)",
    "> script",
    "  script: 13 lines, 150 words",
    "> factcheck",
    "  ▸ Claude (sonnet): fact-checking 13 lines on the web…",
    '  🔎 web search "how many parameters does a language model have"',
    "  ✓ Claude done in 41 s · $0.09 · 2 tool uses",
    "  factcheck: failed to reach one source, retrying",
    "  factcheck: passed, 3 sources",
    "  cost: $0.31 over 5 Claude calls, 92s",
    "Done. Claude cost: $0.31 over 5 Claude calls, 92s (API list price).",
  ];
  const spawnCli = (args: string[], log: string) => {
    const child = Object.assign(new EventEmitter(), { pid: 4242 });
    if (args[0] === "check-keys") {
      appendFileSync(log, ["OK  YouTube API key: Works", "FIX YouTube login: Keys saved: press Connect YouTube", "OK  Claude API key: Works", "--  Google voice: Not added: videos use the free Kokoro voice", "1 to fix", ""].join("\n"));
      setTimeout(() => child.emit("exit", 0), 300);
    } else if (args[0] === "run") {
      RUN_OUTPUT.forEach((l, i) => setTimeout(() => appendFileSync(log, `${l}\n`), 150 * (i + 1)));
      setTimeout(() => child.emit("exit", 0), 150 * (RUN_OUTPUT.length + 2));
    } else setTimeout(() => child.emit("exit", 0), args[0] === "plan" ? 3000 : 500);
    return child as unknown as ChildProcess;
  };
  // A fake AI: each call's label says which answer it gets (E36's LinkedIn calls).
  const answers: Record<string, unknown> = { "reading your LinkedIn profile": LI_CAPTURE, "drafting your LinkedIn post": LI_DRAFT, "refining your LinkedIn post": { ...LI_DRAFT, text: "Shorter: one VM runs our whole video pipeline. Costs fell by half. Would you do it?" } };
  // E44: a post about "the AI is down" fails to draft (Failed + Retry); LinkedIn writing costs a little, with its model.
  let drafts = 0;
  const ask = (async (p: string, schema: { parse(v: unknown): unknown }, o?: { label?: string }) => {
    const li = /LinkedIn post/.test(o?.label ?? "");
    if (li && /the AI is down/i.test(p)) throw new Error("The AI is overloaded right now");
    if (o?.label === "planning your posts") {
      if (/please fail/i.test(p)) throw new Error("fixture: the AI is down");
      const points = ["Start slow", "Keep time", "Practise daily"].map((text) => ({ text, links: ["https://example.com/tips"], own: false }));
      const angles = { video: "The full answer", carousel: "Five steps", text: "One common mistake", image: "One habit", short: "One surprising line", pdf: "A checklist" };
      return { data: schema.parse({ points, angles }), usage: { usd: 0, ms: 1 } };
    }
    if (o?.label === "writing your story") return { data: schema.parse({ lines: Array.from({ length: Number(/exactly (\d+) scenes/.exec(p)?.[1] ?? 12) }, (_, i) => ({ text: `Story line ${i + 1}`, picture: "a desk" })) }), usage: { usd: 0, ms: 1 } };
    if (o?.label === "checking the facts") return { data: schema.parse({ flags: [], cautions: [], sources: [] }), usage: { usd: 0, ms: 1 } };
    if (o?.label === "changing your draft") return { data: schema.parse({ say: "Done. The title is shorter. The text did not change.", title: "Shorter title", text: null, pages: null }), usage: { usd: 0, ms: 1 } };
    if (o?.label === "writing your drafts") {
      const n = ++drafts;
      const pages = /Also write "pages"/.test(p) ? { pages: [1, 2, 3, 4].map((i) => ({ title: `Step ${i}`, body: "Slowly." })) } : {};
      return { data: schema.parse({ ...pages, titles: [`Start slow ${n}`, `Count aloud ${n}`, `Why speed waits ${n}`], text: { youtube: `About ${n}`, linkedin: `Slow practice works ${n}`, instagram: `Slow ${n} #music`, x: `Slow ${n}.` } }), usage: { usd: 0, ms: 1 } };
    }
    return { data: schema.parse(answers[o?.label ?? ""]), usage: li ? { usd: 0.0123, ms: 1, model: "fixture-writer" } : { usd: 0, ms: 1 } };
  }) as never;
  const env = { API_RATE_SCALE: "100", YT_API_KEY: "AIzaSyFAKE-fixture-key-abcdefghijkl9Zz1", ANTHROPIC_API_KEY: "sk-ant-api03-FAKE-fixture-key-0123456789", SECRETS_KEY: "e2e-fixture-secrets-key-0123456789abcdef", OPENAI_API_KEY: "sk-FAKE-fixture-openai-key-0123456789", ...(process.env.DASHBOARD_ORIGINS ? { DASHBOARD_ORIGINS: process.env.DASHBOARD_ORIGINS } : {}) };
  const users = process.env.E2E_AUTH === "1" ? createUsers({ root, dir: memoryDirectory("owner", "owner@example.com"), ownerId: "owner", ownerStore: store, env }) : undefined;
  // E18: Fish Audio and Sarvam, faked: cloning returns a new id, deleting succeeds; nothing leaves this machine.
  let voices = 0;
  const sample = Buffer.from(wav(1)).toString("base64"); // S18.6: every voice sample is one second of a quiet tone
  const providers = (async (url: string, init?: { method?: string }) => {
    const u = String(url);
    if (u === "https://api.openai.com/v1/audio/transcriptions") return Response.json({ text: "Warm up before you play.", duration: 2 });
    if (u.startsWith("https://texttospeech.googleapis.com/")) return Response.json({ audioContent: sample });
    if (!/^https:\/\/api\.(fish\.audio|sarvam\.ai)\//.test(u)) return new Response("{}", { status: 404 });
    if (init?.method === "DELETE") return new Response("{}", { status: 200 });
    if (u === "https://api.fish.audio/v1/tts") return new Response(new Uint8Array(wav(1)), { headers: { "content-type": "audio/wav" } });
    if (u === "https://api.sarvam.ai/text-to-speech") return Response.json({ request_id: "e2e", audios: [sample] });
    if (u === "https://api.sarvam.ai/voices/clone") return Response.json({ audio_b64: sample });
    voices++;
    return new Response(JSON.stringify(String(url).includes("fish") ? { _id: `fish-voice-${voices}` } : { data: { voice_id: `svc-${voices}` } }), { status: 201 });
  }) as unknown as typeof fetch;
  setFeatures(fixtureFeatures("open", []));
  const server = createDashboard({ store, root, env, spawnCli, ask, fetch: providers,
    drawCard: async (_props, out) => writeFileSync(out, Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64")),
    // E47 (#168): source links never leave the machine: one good article, everything else is a dead link.
    accountStates: () => e2eStates, posts: e2ePosts, getPage: async (url) => (url.hostname === "example.com" ? { status: 200, type: "text/html", body: `<title>Practice tips</title><article><p>${"Practise slowly every day. ".repeat(8)}</p></article>` } : { status: 404, type: "text/html", body: "" }), now: () => new Date("2026-12-04T04:00:00Z"), linkedin: memoryLinkedIn(), draw: () => async () => ({ data: LI_PNG, mime: "image/png", usd: 0.039, model: "fixture-image" }), ...(users ? { auth: fixtureAuth(), users } : {}) });
  const handle = server.listeners("request")[0] as (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void;
  server.removeAllListeners("request");
  server.on("request", (req, res) => {
    const u = new URL(req.url ?? "/", "http://fixture");
    // E54: one pass of the posting engine with the fake platform, at ?at=.
    if (req.method === "POST" && u.pathname === "/__e2e/post-due") {
      const fake = fakeSender(e2eSent);
      const at = new Date(u.searchParams.get("at")!);
      return void postDue(e2ePosts, [...e2eUsers], { youtube: fake, instagram: fake, linkedin: fake, x: fake }, () => at).then(() => res.end(String(e2eSent.length)));
    }
    if (req.method === "POST" && u.pathname === "/__e2e/connected") {
      const list = (u.searchParams.get("list") ?? "").split(",");
      const rest = u.searchParams.get("rest") === "soon" ? "soon" : "off";
      e2eStates = Object.fromEntries(["youtube", "instagram", "linkedin", "x"].map((p) => [p, list.includes(p) ? "connected" : rest]));
      return void res.end("ok");
    }
    if (req.method !== "POST" || u.pathname !== "/__e2e/features") return handle(req, res);
    setFeatures(fixtureFeatures(u.searchParams.get("mode"), (u.searchParams.get("hide") ?? "").split(",").filter(Boolean), (u.searchParams.get("show") ?? "").split(",").filter(Boolean)));
    res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
  });
  // As the dashboard command does (E16): the owner's .env keys are copied into their saved keys once, before serving.
  void (users ? users.importOwnerKeys() : Promise.resolve("")).then(() =>
    server.listen(E2E_PORT, "127.0.0.1", () => console.log(`fixture dashboard on http://127.0.0.1:${E2E_PORT}`)),
  );
  const stop = () => {
    server.close();
    rmSync(root, { recursive: true, force: true });
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
