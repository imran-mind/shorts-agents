// E21: the feature config (config/features.yml): loading and its refusals, the effective choices, moving saved
// choices that were turned off, the public view, enforcement in the API, platform keys, the voice and Gemini.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { createDashboard, routeSection } from "../src/api/server.ts";
import {
  FEATURES_DIR,
  defaultChoices,
  fixedVideoChoices,
  loadFeatures,
  openFeatures,
  pick,
  providerKeyNames,
  publicFeatures,
  resolve,
  savedKeyUsable,
  sectionVisible,
  setFeatures,
  staleChoices,
  syncSaved,
  type Features,
  type SavedChoices,
} from "../src/lib/features.ts";
import { geminiBody, geminiCost } from "../src/lib/gemini.ts";
import { checkYouTube, loadToken, SCOPES, tokenPath, writeToken } from "../src/lib/oauth.ts";
import { ask, needKey } from "../src/lib/llm.ts";
import { disabledChoice } from "../src/lib/settings.ts";
import { createStore, ROOT } from "../src/lib/store.ts";
import { createUsers, memoryDirectory } from "../src/lib/users.ts";
import { voiceArgs } from "../src/lib/video.ts";

/** The site's real choices (the unit tests otherwise run with everything open: test/setup.ts). */
const REAL = loadFeatures({ env: {} });

/** Runs a test with the real config, then back to the open one. */
function real(t: TestContext): Features {
  setFeatures(REAL);
  t.after(() => setFeatures(openFeatures()));
  return REAL;
}

/** A config folder holding the real file changed by `change` (and an optional override file). */
function folder(t: TestContext, change: (raw: Record<string, any>) => void, override?: [string, string]): string {
  const dir = mkdtempSync(join(tmpdir(), "shorts-features-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const raw = parse(readFileSync(join(FEATURES_DIR, "features.yml"), "utf8")) as Record<string, any>;
  change(raw);
  writeFileSync(join(dir, "features.yml"), stringify(raw));
  if (override) writeFileSync(join(dir, override[0]), override[1]);
  return dir;
}

const OLD: SavedChoices = {
  video: { engine: "google", fishModel: "s3-pro" },
  llm: { provider: "openai", openaiModel: "gpt-5.4-mini" },
  models: { text: "sonnet", research: "sonnet", video: "opus" },
};

test("features.yml: loads; the defaults are the cheapest; every default is enabled", () => {
  const r = resolve(defaultChoices(REAL), REAL);
  assert.deepEqual(r, { engine: "fish", fishModel: "s3-pro-free", writer: { provider: "claude", model: "haiku" }, research: "haiku", video: "sonnet" });
  assert.equal(REAL.keys.mode, "platform");
  for (const s of ["apiKeys", "telegramBot", "youtubeConnection"] as const) assert.equal(sectionVisible(s, REAL), false, s);
  for (const s of ["youtubeStatusBadge", "aiWriter", "audioSettings"] as const) assert.equal(sectionVisible(s, REAL), true, s);
});

test("features.yml: a bad file stops start-up with a clear message", (t) => {
  const bad: [string, (raw: Record<string, any>) => void, RegExp][] = [
    ["disabled default model", (r) => ((r.ai.writer.providers.claude.models.haiku.enabled = false), (r.ai.writer.providers.claude.models.sonnet.enabled = true)), /default model is disabled/],
    ["two default providers", (r) => (r.ai.writer.providers.openai.default = true), /exactly one provider needs default: true \(found 2\)/],
    ["unknown provider", (r) => (r.ai.writer.providers.mistral = { enabled: false, label: "M", models: { m1: { enabled: false, default: true } } }), /unknown provider/],
    ["a key value", (r) => (r.ai.writer.providers.openai.label = "sk-abcdefghijklmnopqrstuvwxyz"), /looks like a key or token/],
    ["an unknown field", (r) => (r.sections.newThing = { visible: true }), /invalid/],
    ["no enabled provider", (r) => Object.values(r.ai.video.providers).forEach((p: any) => (p.enabled = false)), /enable at least one provider/],
  ];
  for (const [what, change, msg] of bad) assert.throws(() => loadFeatures({ dir: folder(t, change), env: {} }), msg, what);
  const yamlBroken = folder(t, () => {});
  writeFileSync(join(yamlBroken, "features.yml"), "audio: [unclosed");
  assert.throws(() => loadFeatures({ dir: yamlBroken, env: {} }), /isn't valid YAML/);
});

test("features.yml: FEATURES_ENV merges features.<env>.yml over the base; a broken override is refused", (t) => {
  const dir = folder(t, () => {}, ["features.staging.yml", "sections:\n  telegramBot: { visible: true }\nkeys:\n  mode: own\n"]);
  const f = loadFeatures({ dir, env: { FEATURES_ENV: "staging" } });
  assert.deepEqual([f.sections.telegramBot.visible, f.keys.mode, f.sections.apiKeys.visible], [true, "own", false]);
  assert.equal(loadFeatures({ dir, env: { FEATURES_ENV: "production" } }).keys.mode, "platform"); // no file: the base
  const broken = folder(t, () => {}, ["features.staging.yml", "ai:\n  writer:\n    providers:\n      claude:\n        enabled: false\n"]);
  assert.throws(() => loadFeatures({ dir: broken, env: { FEATURES_ENV: "staging" } }), /default provider claude is disabled/);
  assert.throws(() => loadFeatures({ dir, env: { FEATURES_ENV: "../x" } }), /FEATURES_ENV/);
});

test("resolve and pick never return a turned-off provider or model", () => {
  assert.deepEqual(resolve(OLD, REAL), { engine: "fish", fishModel: "s3-pro-free", writer: { provider: "openai", model: "gpt-6-luna" }, research: "haiku", video: "sonnet" });
  assert.deepEqual(pick("writer", "claude", "opus", REAL), { provider: "claude", model: "haiku" });
  assert.deepEqual(pick("writer", "nobody", "x", REAL), { provider: "claude", model: "haiku" });
  assert.deepEqual(pick("writer", "gemini", "gemini-9-unknown", REAL), { provider: "gemini", model: "gemini-3.5-flash-lite" });
  assert.deepEqual(pick("video", "claude", "opus", REAL), { provider: "claude", model: "sonnet" });
  assert.deepEqual(pick("voice", "sarvam", undefined, REAL), { provider: "fish", model: "s3-pro-free" });
});

test("saved choices that were turned off move to the defaults, once, and say so", async () => {
  assert.deepEqual(staleChoices(OLD, REAL), [
    ["video.engine", "google", "fish"],
    ["video.fishModel", "s3-pro", "s3-pro-free"],
    ["models.text", "sonnet", "haiku"],
    ["llm.openaiModel", "gpt-5.4-mini", "gpt-6-luna"],
    ["llm.geminiModel", "(none)", "gemini-3.5-flash-lite"],
    ["models.research", "sonnet", "haiku"],
    ["models.video", "opus", "sonnet"],
  ]);
  let saved: SavedChoices = structuredClone(OLD);
  const store = {
    cfg: () => saved,
    updateConfig: async (change: (raw: Record<string, unknown>) => void) => {
      const raw = structuredClone(saved) as unknown as Record<string, unknown>;
      change(raw);
      saved = raw as unknown as SavedChoices;
    },
  };
  const lines = await syncSaved(store, REAL);
  assert.ok(lines.includes("llm.openaiModel gpt-5.4-mini is turned off on this site: now gpt-6-luna"), lines.join("\n"));
  assert.deepEqual([saved.video.engine, saved.llm.openaiModel, saved.models.video, saved.llm.provider], ["fish", "gpt-6-luna", "sonnet", "openai"]);
  assert.deepEqual(await syncSaved(store, REAL), []); // nothing left to move
});

test("the public config: only what the page shows, never key names, prices, turned-off entries or the keys mode", () => {
  const p = publicFeatures(REAL);
  const text = JSON.stringify(p);
  for (const bad of ["apiKeyEnv", "_KEY", "sk-", "price", "platform", "gpt-5.4-mini", "opus", "sarvam", "google"]) assert.ok(!text.includes(bad), bad);
  assert.deepEqual(p.voice.providers.map((x) => x.id), ["fish", "kokoro"]);
  assert.deepEqual(p.writer.providers.map((x) => [x.id, x.models.find((m) => m.default)?.id]), [["claude", "haiku"], ["openai", "gpt-6-luna"], ["gemini", "gemini-3.5-flash-lite"]]);
  assert.equal(p.writer.providers[0]!.models[0]!.tag, "Most affordable");
  assert.deepEqual(p.video.providers[0]!.models.map((m) => m.id), ["sonnet"]);
  assert.equal(p.sections.apiKeys, false);
  assert.deepEqual(p.cloneProviders, ["fish"]);
});

test("settings: a turned-off provider or model is refused by name", () => {
  assert.match(disabledChoice({ openaiModel: "gpt-5.4-mini" }, REAL) ?? "", /turned off/);
  assert.match(disabledChoice({ engine: "google" }, REAL) ?? "", /turned off/);
  assert.equal(disabledChoice({ provider: "gemini", geminiModel: "gemini-3.5-flash-lite", engine: "fish" }, REAL), null);
});

test("hidden sections: their routes are named, and with the real config answer 404; the public config is served", async (t) => {
  assert.equal(routeSection("POST", "/api/cmd", new URLSearchParams("c=check-keys")), "apiKeys");
  assert.equal(routeSection("POST", "/api/cmd", new URLSearchParams("c=telegram-id")), "telegramBot");
  assert.equal(routeSection("POST", "/api/cmd", new URLSearchParams("c=run")), null);
  assert.equal(routeSection("POST", "/api/voice/clone", new URLSearchParams()), "cloneVoice");
  real(t);
  const root = mkdtempSync(join(tmpdir(), "shorts-features-api-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  cpSync(join(ROOT, "prompts"), join(root, "prompts"), { recursive: true });
  mkdirSync(join(root, "data"), { recursive: true });
  const store = createStore(root);
  const server = createDashboard({ store, root, env: {} });
  const base = await new Promise<string>((done) => server.listen(0, "127.0.0.1", () => done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));
  t.after(() => server.close());
  const post = (path: string, body: unknown = {}) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json", "x-shorts-dashboard": "1" }, body: JSON.stringify(body) });
  assert.equal((await post("/api/cmd?c=check-keys")).status, 404);
  assert.equal((await post("/api/cmd?c=telegram-id")).status, 404);
  assert.equal((await post("/api/secret", { name: "OPENAI_API_KEY" })).status, 404);
  assert.equal((await post("/api/settings", { openaiModel: "gpt-5.4-mini" })).status, 400);
  // Issue #95: the retired video model field is ignored (the rest of the change is saved).
  assert.equal((await post("/api/settings", { videoModel: "opus", targetSeconds: 55 })).status, 200);
  const pub = (await (await fetch(base + "/api/config/public")).json()) as { sections: Record<string, boolean> };
  assert.equal(pub.sections.telegramBot, false);
  assert.ok(!JSON.stringify(pub).includes("apiKeyEnv"));
});

test("platform keys: every job runs on the site's provider keys; a user's saved keys and Telegram are not used", async (t) => {
  real(t);
  assert.deepEqual(providerKeyNames(REAL).sort(), ["ANTHROPIC_API_KEY", "FISH_AUDIO_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"]);
  assert.deepEqual([savedKeyUsable("OPENAI_API_KEY", REAL), savedKeyUsable("TELEGRAM_BOT_TOKEN", REAL), savedKeyUsable("YT_CLIENT_ID", REAL)], [false, false, false]);
  const r = mkdtempSync(join(tmpdir(), "shorts-features-users-"));
  t.after(() => rmSync(r, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(r, "config.json"));
  const env = { ANTHROPIC_API_KEY: "site-claude", OPENAI_API_KEY: "site-openai", GEMINI_API_KEY: "site-gemini", FISH_AUDIO_API_KEY: "site-fish", SARVAM_API_KEY: "site-sarvam", SECRETS_KEY: randomBytes(32).toString("hex") };
  const users = createUsers({ root: r, dir: memoryDirectory("owner", "boss@example.com"), ownerId: "owner", ownerStore: createStore(r), env });
  const a = await users.forEmail("a@example.com");
  await users.saveSecret(a.userId, "OPENAI_API_KEY", "sk-amy-own-key-abcdefghijklmnop");
  await users.saveSecret(a.userId, "TELEGRAM_BOT_TOKEN", "123456789:AAH-abcdefghijklmnopqrstuvwxyz012345");
  const job = await users.envFor(a);
  assert.deepEqual(
    [job.ANTHROPIC_API_KEY, job.OPENAI_API_KEY, job.GEMINI_API_KEY, job.FISH_AUDIO_API_KEY, job.SARVAM_API_KEY, job.TELEGRAM_BOT_TOKEN, job.SHORTS_KEYS],
    ["site-claude", "site-openai", "site-gemini", "site-fish", undefined, undefined, "platform"],
  );
  assert.match(needKey({ SHORTS_OWN_KEYS: "1", SHORTS_KEYS: "platform" }, "gemini") ?? "", /site owner needs to add GEMINI_API_KEY/);
});

test("voice: a turned-off engine speaks with the default (Fish: Kokoro until a clone), and says so", () => {
  const v = { engine: "google" as const, voice: "en-IN-Chirp3-HD-Fenrir", kokoroVoice: "af_heart", hinglishVoice: "hi-IN-Chirp3-HD-Fenrir", fishModel: "s3-pro" as const };
  const none = voiceArgs("e01", v, { GOOGLE_TTS_API_KEY: "k", FISH_AUDIO_API_KEY: "f" }, "english", REAL);
  assert.deepEqual(none.args, ["tts/voice.py", "e01", "--voice", "af_heart"]);
  assert.match(none.note ?? "", /google voice is turned off on this site, so fish was used; no cloned voice/);
  const cloned = voiceArgs("e01", { ...v, clones: { fish: { "en-IN": { id: "c1" } } } }, { FISH_AUDIO_API_KEY: "f" }, "english", REAL);
  assert.deepEqual(cloned.args, ["tts/voice.py", "e01", "--engine", "fish", "--voice", "c1", "--model", "s3-pro-free", "--lang", "en-IN"]);
});

test("Gemini: the request (JSON schema, Google Search), the key header, the cost, and a bad answer asked once more", async (t) => {
  const body = geminiBody({ prompt: "p", system: "s", jsonSchema: { type: "object" }, model: "gemini-3.5-flash-lite", web: true });
  assert.deepEqual(body, {
    systemInstruction: { parts: [{ text: "s" }] },
    contents: [{ role: "user", parts: [{ text: "p" }] }],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: { type: "object" } },
    tools: [{ google_search: {} }],
  });
  assert.equal("tools" in geminiBody({ prompt: "p", system: "s", jsonSchema: {}, model: "m", web: false }), false);
  assert.equal(geminiCost("gemini-3.5-flash-lite", { promptTokenCount: 1_000_000, candidatesTokenCount: 1_000_000 }, 0, REAL), 2.8);
  assert.equal(Math.round(geminiCost("gemini-3.5-flash-lite", { promptTokenCount: 0 }, 1, REAL) * 1000) / 1000, 0.014);

  real(t);
  const calls: { url: string; headers: Record<string, string>; body: Record<string, any> }[] = [];
  const answers = [
    { candidates: [{ content: { parts: [{ text: "not json" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } },
    { candidates: [{ content: { parts: [{ text: '{"greeting":"hi"}' }] }, finishReason: "STOP", groundingMetadata: { webSearchQueries: ["q"] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } },
  ];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    return Response.json(answers[calls.length - 1]);
  }) as unknown as typeof fetch;
  const env = { GEMINI_API_KEY: "AIza-test", SHORTS_OWN_KEYS: "1" };
  const r = await ask("hello", z.object({ greeting: z.string() }), { env, llm: { provider: "gemini", openaiModel: "gpt-6-luna", geminiModel: "gemini-3.5-flash-lite" }, tools: ["WebSearch"], fetch: fake });
  assert.deepEqual(r.data, { greeting: "hi" });
  assert.equal(r.usage.provider, "gemini");
  assert.equal(calls.length, 2);
  assert.match(calls[0]!.url, /models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(calls[0]!.headers["x-goog-api-key"], "AIza-test");
  assert.deepEqual(calls[0]!.body.tools, [{ google_search: {} }]);
  // A turned-off Gemini model is never called: the default one is.
  calls.length = 0;
  answers.splice(0, 1);
  await ask("hello", z.object({ greeting: z.string() }), { env, llm: { provider: "gemini", openaiModel: "gpt-6-luna", geminiModel: "gemini-4-hydrogen" }, fetch: fake });
  assert.match(calls[0]!.url, /gemini-3\.5-flash-lite/);
});

test("the YouTube token is sealed at rest with SECRETS_KEY; a plain old file is sealed the first time it's read", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "shorts-token-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { SECRETS_KEY: randomBytes(32).toString("hex") };
  const token = { refresh_token: "1//refresh-secret", scope: SCOPES.join(" "), created: "2026-12-09T00:00:00Z", clientId: "client-1" };
  writeToken(dir, token, env);
  const file = readFileSync(tokenPath(dir), "utf8");
  assert.ok(!file.includes("refresh-secret") && file.includes("sealed"));
  assert.deepEqual(loadToken(dir, env), token);
  assert.throws(() => loadToken(dir, {}), /SECRETS_KEY/);
  writeFileSync(tokenPath(dir), JSON.stringify(token)); // a file from before E21
  assert.deepEqual(loadToken(dir, env), token);
  assert.ok(!readFileSync(tokenPath(dir), "utf8").includes("refresh-secret"));
  writeToken(dir, token, {}); // login off, no SECRETS_KEY: plain, as before
  assert.ok(readFileSync(tokenPath(dir), "utf8").includes("refresh-secret"));
});

test("YouTube status: connected only after a refresh works; reconnect when Google refuses or it doesn't fit; none without one", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "shorts-ytstatus-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const google = (ok: boolean) => (async () => (ok ? Response.json({ access_token: "a", expires_in: 3600 }) : Response.json({ error: "invalid_grant" }, { status: 400 }))) as unknown as typeof fetch;
  const c = { clientId: "client-1", clientSecret: "s", dataDir: dir };
  assert.equal(await checkYouTube({ ...c, fetch: google(true) }), "none");
  writeToken(dir, { refresh_token: "r", scope: SCOPES.join(" "), created: "x", clientId: "client-1" }, {});
  assert.equal(await checkYouTube({ ...c, fetch: google(true) }), "connected");
  assert.equal(await checkYouTube({ ...c, fetch: google(false) }), "reconnect");
  assert.equal(await checkYouTube({ ...c, clientId: "client-2", fetch: google(true) }), "reconnect"); // made with another app
  writeToken(dir, { refresh_token: "r", scope: SCOPES[0], created: "x", clientId: "client-1" }, {});
  assert.equal(await checkYouTube({ ...c, fetch: google(true) }), "reconnect"); // a permission is missing
});

test("video model and engine (#95): every video uses the config's model and the only renderer, whatever was saved", () => {
  const saved = { models: { video: "opus", text: "sonnet", research: "sonnet" }, video: { renderer: "ffmpeg", engine: "fish" } } as unknown as { models: { video: string }; video: { renderer: string } };
  const fixed = fixedVideoChoices(saved, REAL);
  assert.deepEqual([fixed.models.video, fixed.video.renderer], ["sonnet", "remotion"]);
  assert.equal(fixedVideoChoices(fixed, REAL), fixed); // already right: the same object back
});
