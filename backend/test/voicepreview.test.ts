// Voice samples (S18.6): lib/voicepreview.ts and POST /api/voice/preview, with the providers faked.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createDashboard } from "../src/api/server.ts";
import { configSchema } from "../src/lib/schemas.ts";
import { settingsInputSchema } from "../src/lib/settings.ts";
import { createStore, ROOT } from "../src/lib/store.ts";
import { voiceArgs } from "../src/lib/video.ts";
import { PREVIEW_LINES, SARVAM_DEFAULT, SARVAM_MODEL, SARVAM_VOICES } from "../src/lib/voices.ts";
import { newUserConfig } from "../src/lib/users.ts";
import { previewVoice } from "../src/lib/voicepreview.ts";
import { readWav } from "../src/lib/wav.ts";
import { wav } from "./wav-fixture.ts";

type Call = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

/** A fetch that answers each provider the way it really does: Google and Sarvam base64 JSON, Fish raw WAV. */
function fakeProviders(status = 200) {
  const calls: Call[] = [];
  const audio = Buffer.from(wav(1)).toString("base64");
  const f = (async (url: string, init: { method?: string; headers: Record<string, string>; body?: string }) => {
    if (init.method === "DELETE") return new Response("{}", { status: 200 }); // removing a clone
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body ?? "{}") as Record<string, unknown> });
    if (status !== 200) return new Response(JSON.stringify({ error: { message: "bad key" } }), { status });
    if (url.includes("fish.audio")) return new Response(new Uint8Array(wav(1)), { headers: { "content-type": "audio/wav" } });
    if (url.includes("googleapis")) return Response.json({ audioContent: Buffer.from(new Uint8Array(4800)).toString("base64") }); // raw PCM, no header
    if (url.endsWith("/voices/clone")) return Response.json({ audio_b64: audio });
    return Response.json({ request_id: "r1", audios: [audio] });
  }) as unknown as typeof fetch;
  return { calls, f };
}

test("voice sample: each provider's exact call, and a WAV back", async () => {
  const { calls, f } = fakeProviders();
  const sarvam = await previewVoice({ engine: "sarvam", voice: "ritu_en_reels", language: "english", key: "sv-key", fetch: f });
  assert.equal(readWav(sarvam).sampleRate, 24_000);
  assert.equal(calls[0]!.url, "https://api.sarvam.ai/text-to-speech");
  assert.equal(calls[0]!.headers["api-subscription-key"], "sv-key");
  assert.deepEqual(calls[0]!.body, { text: PREVIEW_LINES.english, language_code: "en-IN", model: SARVAM_MODEL, speaker: "ritu_en_reels", speech_sample_rate: 24_000, output_audio_codec: "wav" });

  await previewVoice({ engine: "sarvam", voice: "svc-1", clone: true, language: "hinglish", key: "sv-key", fetch: f });
  assert.equal(calls[1]!.url, "https://api.sarvam.ai/voices/clone");
  assert.deepEqual(calls[1]!.body, { voice_id: "svc-1", text: PREVIEW_LINES.hinglish, language_code: "hi-IN" }); // JSON, not a form

  const fish = await previewVoice({ engine: "fish", voice: "fish-1", language: "english", key: "fk", fishModel: "s3-pro", fetch: f });
  assert.ok(readWav(fish).seconds > 0);
  assert.equal(calls[2]!.url, "https://api.fish.audio/v1/tts");
  assert.deepEqual([calls[2]!.headers.authorization, calls[2]!.headers.model, calls[2]!.body.reference_id], ["Bearer fk", "s3-pro", "fish-1"]);

  const google = await previewVoice({ engine: "google", voice: "en-IN-Chirp3-HD-Orus", language: "english", key: "AIza-k", fetch: f });
  assert.equal(readWav(google).sampleRate, 24_000); // the raw PCM got a WAV header
  assert.match(calls[3]!.url, /^https:\/\/texttospeech\.googleapis\.com\/v1\/text:synthesize\?key=AIza-k$/);
  assert.deepEqual(calls[3]!.body.voice, { languageCode: "en-IN", name: "en-IN-Chirp3-HD-Orus" });
});

test("voice sample: a refused key is advice, never the key", async () => {
  const { f } = fakeProviders(401);
  await assert.rejects(previewVoice({ engine: "sarvam", voice: "ritu_en_reels", language: "english", key: "secret-sarvam-key", fetch: f }), (e: Error) => {
    assert.match(e.message, /Sarvam refused the key: check it in Profile → Audio settings/);
    assert.ok(!e.message.includes("secret-sarvam-key"));
    return true;
  });
  const down = (async () => {
    throw new Error("connect ECONNREFUSED https://texttospeech.googleapis.com/v1/text:synthesize?key=AIza-secret");
  }) as unknown as typeof fetch;
  await assert.rejects(previewVoice({ engine: "google", voice: "en-IN-Chirp3-HD-Orus", language: "english", key: "AIza-secret", fetch: down }), (e: Error) => !e.message.includes("AIza-secret"));
});

test("Sarvam voices: the lists, the config defaults, settings and voiceArgs (S18.6)", () => {
  assert.equal(SARVAM_VOICES.english.length, 62);
  assert.equal(SARVAM_VOICES.hinglish.length, 129);
  assert.ok(SARVAM_VOICES.hinglish.slice(0, 13).every((v) => v.includes("_enhi_"))); // the mixed voices first
  // An older config (no Sarvam voice fields) still parses, with the defaults.
  const raw = JSON.parse(readFileSync(join(ROOT, "config.json"), "utf8"));
  delete raw.video.sarvamVoice;
  delete raw.video.sarvamHinglishVoice;
  const cfg = configSchema.parse(raw);
  assert.deepEqual([cfg.video.sarvamVoice, cfg.video.sarvamHinglishVoice], [SARVAM_DEFAULT.english, SARVAM_DEFAULT.hinglish]);
  assert.equal(settingsInputSchema.safeParse({ sarvamVoice: "ritu_en_reels" }).success, true);
  assert.equal(settingsInputSchema.safeParse({ sarvamVoice: "clone" }).success, true);
  assert.equal(settingsInputSchema.safeParse({ sarvamVoice: "ritu_hi_reels" }).success, false); // a Hindi voice for English videos
  assert.equal(settingsInputSchema.safeParse({ sarvamHinglishVoice: "ritu_hi_reels" }).success, true);
  assert.equal(settingsInputSchema.safeParse({ sarvamHinglishVoice: "anyone" }).success, false);

  const v = { engine: "sarvam" as const, voice: "en-IN-Chirp3-HD-Fenrir", kokoroVoice: "af_heart", hinglishVoice: "hi-IN-Chirp3-HD-Fenrir", sarvamVoice: "ritu_en_reels", sarvamHinglishVoice: "clone" };
  const key = { SARVAM_API_KEY: "k" };
  assert.deepEqual(voiceArgs("e01", v, key).args, ["tts/voice.py", "e01", "--engine", "sarvam", "--voice", "ritu_en_reels", "--lang", "en-IN"]); // no clone needed
  const noClone = voiceArgs("e01", v, key, "hinglish");
  assert.deepEqual(noClone.args, ["tts/voice.py", "e01", "--voice", "af_heart"]);
  assert.match(noClone.note ?? "", /no cloned voice at Sarvam yet/);
  assert.deepEqual(voiceArgs("e01", { ...v, clones: { sarvam: { "hi-IN": { id: "svc-9" } } } }, key, "hinglish").args, ["tts/voice.py", "e01", "--engine", "sarvam", "--voice", "svc-9", "--clone", "--lang", "hi-IN"]);
  assert.match(voiceArgs("e01", v, {}).note ?? "", /no Sarvam key/);
  assert.deepEqual(voiceArgs("e01", { ...v, sarvamVoice: undefined }, key).args.slice(4, 6), ["--voice", SARVAM_DEFAULT.english]); // an older config
});

async function server(t: TestContext, env: NodeJS.ProcessEnv = { SARVAM_API_KEY: "sv-key-0123456789abcdef", FISH_AUDIO_API_KEY: "fish-key-0123456789abc", GOOGLE_TTS_API_KEY: "AIzaSy-google-0123456789" }) {
  const root = mkdtempSync(join(tmpdir(), "shorts-sample-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  const store = createStore(root);
  const p = fakeProviders();
  let slow: (() => void) | null = null;
  const f = (async (url: string, init: never) => {
    if (slow) await new Promise<void>((d) => (slow = d));
    return p.f(url, init);
  }) as unknown as typeof fetch;
  const dash = createDashboard({ store, root, env, fetch: f });
  await new Promise<void>((d) => dash.listen(0, "127.0.0.1", d));
  t.after(() => dash.close());
  const base = `http://127.0.0.1:${(dash.address() as AddressInfo).port}`;
  const play = (body: unknown, headers: Record<string, string> = { "x-shorts-dashboard": "1" }) =>
    fetch(`${base}/api/voice/preview`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { root, store, calls: p.calls, play, base, hold: () => (slow = () => undefined), release: () => slow?.() };
}

test("POST /api/voice/preview: checks the voice, key and clone; answers WAV; replays from memory; nothing on disk", async (t) => {
  const s = await server(t);
  const bad: [unknown, number, RegExp][] = [
    [{ engine: "eleven", voice: "x", language: "english" }, 400, /Pick Google, Fish Audio or Sarvam/],
    [{ engine: "sarvam", voice: "ritu_hi_reels", language: "english" }, 400, /Pick one of the Sarvam voices/],
    [{ engine: "google", voice: "en-US-Wavenet-A", language: "english" }, 400, /Pick one of the Google voices/],
    [{ engine: "fish", voice: "fish-1", language: "english" }, 400, /only with your cloned voice/],
    [{ engine: "fish", voice: "clone", language: "english" }, 400, /Clone your voice at Fish Audio first/],
  ];
  for (const [body, status, want] of bad) {
    const r = await s.play(body);
    assert.equal(r.status, status, JSON.stringify(body));
    assert.match(((await r.json()) as { error: string }).error, want);
  }
  assert.equal((await s.play({ engine: "sarvam", voice: "ritu_en_reels", language: "english" }, {})).status, 403); // a write: the dashboard header
  assert.equal(s.calls.length, 0);

  const r = await s.play({ engine: "sarvam", voice: "ritu_en_reels", language: "english" });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "audio/wav");
  assert.ok(readWav(new Uint8Array(await r.arrayBuffer())).seconds > 0);
  assert.equal((await s.play({ engine: "sarvam", voice: "ritu_en_reels", language: "english" })).status, 200);
  assert.equal(s.calls.length, 1); // the replay came from memory

  // The cloned voice: its id goes to the provider, never back to the browser.
  await s.store.updateConfig((raw) => {
    (raw.video as Record<string, unknown>).clones = { sarvam: { id: "svc-secret-id", at: "x", consentAt: "x" } };
  });
  const c = await s.play({ engine: "sarvam", voice: "clone", language: "hinglish" });
  assert.equal(c.status, 200);
  assert.equal(s.calls[1]!.body.voice_id, "svc-secret-id");
  assert.ok(!Buffer.from(await c.arrayBuffer()).toString("latin1").includes("svc-secret-id"));
  assert.equal((await s.play({ engine: "google", voice: "hi-IN-Chirp3-HD-Orus", language: "hinglish" })).status, 200);
  const files = readdirSync(s.root, { recursive: true }).map(String);
  assert.ok(!files.some((f) => /\.wav$/.test(f)), files.join(", "));
});

test("POST /api/voice/preview: no key says where to add it; one sample at a time", async (t) => {
  const none = await server(t, {});
  const r = await none.play({ engine: "sarvam", voice: "ritu_en_reels", language: "english" });
  assert.equal(r.status, 400);
  assert.match(((await r.json()) as { error: string }).error, /Add your Sarvam key in Audio settings/);

  const s = await server(t);
  s.hold();
  const first = s.play({ engine: "sarvam", voice: "ritu_en_reels", language: "english" });
  await new Promise((d) => setTimeout(d, 100));
  const second = await s.play({ engine: "sarvam", voice: "shubh_en_ads", language: "english" });
  assert.equal(second.status, 409);
  s.release();
  assert.equal((await first).status, 200);
});

test("remove a Sarvam clone: a 'clone' choice goes back to Sarvam's default voice", async (t) => {
  const s = await server(t);
  await s.store.updateConfig((raw) => {
    Object.assign(raw.video as object, { sarvamVoice: "clone", sarvamHinglishVoice: "ritu_hi_reels", clones: { sarvam: { id: "svc-1", at: "x", consentAt: "x" } } });
  });
  const r = await fetch(`${s.base}/api/voice/remove?provider=sarvam`, { method: "POST", headers: { "x-shorts-dashboard": "1" } });
  assert.equal(r.status, 200);
  const v = s.store.cfg().video;
  assert.deepEqual([v.sarvamVoice, v.sarvamHinglishVoice, v.clones.sarvam], [SARVAM_DEFAULT.english, "ritu_hi_reels", undefined]);
});

test("a new user never starts on the owner's Sarvam clone choice", () => {
  const owner = configSchema.parse(JSON.parse(readFileSync(join(ROOT, "config.json"), "utf8")));
  owner.video = { ...owner.video, engine: "sarvam", sarvamVoice: "clone", sarvamHinglishVoice: "ritu_hi_reels", clones: { sarvam: { "en-IN": { id: "svc-1", at: "x", consentAt: "x" } } } };
  const v = newUserConfig(owner, "u-new00001").video;
  assert.deepEqual([v.engine, v.sarvamVoice, v.sarvamHinglishVoice, v.clones], ["fish", SARVAM_DEFAULT.english, "ritu_hi_reels", {}]);
});
