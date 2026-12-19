// Clone my voice (E18): POST /api/voice/clone and /api/voice/remove (the providers faked; nothing reaches the network).
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createDashboard } from "../src/api/server.ts";
import { createStore, ROOT } from "../src/lib/store.ts";
import { cloneLanguage, type CloneLanguageEntry } from "../src/lib/clonescripts.ts";
import { wav } from "./wav-fixture.ts";

type Call = { url: string; method: string; form?: FormData };

async function setup(t: TestContext, env: NodeJS.ProcessEnv = { FISH_AUDIO_API_KEY: "fish-key-0123456789abcdef", SARVAM_API_KEY: "sarvam-key-0123456789abcd" }) {
  const root = mkdtempSync(join(tmpdir(), "shorts-voice-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  const store = createStore(root);
  const calls: Call[] = [];
  let ids = 0;
  let status = 201;
  const fakeFetch = (async (url: string, init: { method: string; body?: FormData }) => {
    calls.push({ url, method: init.method, form: init.body });
    if (init.method === "DELETE") return new Response("{}", { status: 200 });
    if (status !== 201) return new Response(JSON.stringify({ message: "nope" }), { status });
    ids++;
    return new Response(JSON.stringify(url.includes("fish") ? { _id: `fish-${ids}` } : { data: { voice_id: `svc-${ids}` } }), { status: 201 });
  }) as unknown as typeof fetch;
  const server = createDashboard({ store, root, env, fetch: fakeFetch, now: () => new Date("2026-12-07T10:00:00Z") });
  await new Promise<void>((d) => server.listen(0, "127.0.0.1", d));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = (path: string, body: Uint8Array | string = wav(30), type = "audio/wav") =>
    fetch(base + path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": type }, body: typeof body === "string" ? body : new Uint8Array(body) });
  const error = async (r: Response) => ((await r.json()) as { error?: string; message?: string });
  return { root, store, calls, send, error, base, failWith: (s: number) => (status = s) };
}

test("clone: consent, provider, key, type and length are all checked before anything is sent", async (t) => {
  const s = await setup(t);
  const cases: [string, Uint8Array | string, string, RegExp][] = [
    ["/api/voice/clone?provider=fish", wav(30), "audio/wav", /Tick the box/],
    ["/api/voice/clone?provider=eleven&consent=1", wav(30), "audio/wav", /Pick Fish Audio or Sarvam/],
    ["/api/voice/clone?provider=fish&consent=1", wav(30), "audio/wav", /Pick a recording language/],
    ["/api/voice/clone?provider=fish&consent=1&lang=hinglish", wav(30), "audio/wav", /Pick a recording language/],
    ["/api/voice/clone?provider=fish&consent=1&lang=en-IN", "{}", "application/json", /audio\/wav/],
    ["/api/voice/clone?provider=fish&consent=1&lang=en-IN", "not a wav file, just text that is long enough to read", "audio/wav", /isn't a WAV file/],
    ["/api/voice/clone?provider=fish&consent=1&lang=en-IN", wav(8), "audio/wav", /8 s: read the whole paragraph \(at least 20 s\)/],
    ["/api/voice/clone?provider=fish&consent=1&lang=en-IN", wav(150, 16_000), "audio/wav", /150 s: keep it under 120 s/],
  ];
  for (const [path, body, type, want] of cases) {
    const r = await s.send(path, body, type);
    assert.equal(r.status, 400, path);
    assert.match((await s.error(r)).error ?? "", want);
  }
  const big = await s.send("/api/voice/clone?provider=fish&consent=1&lang=en-IN", wav(180, 48_000)); // 17 MB
  assert.equal(big.status, 400);
  assert.match((await s.error(big)).error ?? "", /too big/);
  assert.equal(s.calls.length, 0); // nothing reached a provider

  const noKey = await setup(t, {});
  const r = await noKey.send("/api/voice/clone?provider=sarvam&consent=1&lang=en-IN");
  assert.match((await noKey.error(r)).error ?? "", /Add your Sarvam key first/);
});

test("clone: the id is saved with the dates (never the audio), the state shows only the date, a new clone deletes the old one", async (t) => {
  const s = await setup(t);
  const r = await s.send("/api/voice/clone?provider=fish&consent=1&lang=hi-IN");
  assert.equal(r.status, 200);
  assert.match((await s.error(r)).message ?? "", /Your Hindi voice is cloned at Fish Audio: new Hindi and Hinglish videos speak with it/);
  const call = s.calls[0]!;
  assert.equal(call.url, "https://api.fish.audio/model");
  assert.equal(call.form!.get("texts"), cloneLanguage("hi-IN").paragraph); // the Hindi paragraph, in Devanagari, as the transcript
  assert.match(String(call.form!.get("title")), /^Shorts Agent · /);
  const saved = JSON.parse(readFileSync(join(s.root, "config.json"), "utf8")).video.clones;
  assert.deepEqual(saved, { fish: { "hi-IN": { id: "fish-1", at: "2026-12-07T10:00:00.000Z", consentAt: "2026-12-07T10:00:00.000Z" } } });
  // No audio was written anywhere.
  const files = readdirSync(s.root, { recursive: true }).map(String);
  assert.ok(!files.some((f) => /\.(wav|webm|mp3)$/.test(f)), files.join(", "));

  const state = (await (await fetch(`${s.base}/api/state`)).json()) as { profile: { clones: Record<string, unknown>; cloneLanguages: CloneLanguageEntry[] } };
  assert.deepEqual(state.profile.clones, { fish: { "hi-IN": { at: "2026-12-07T10:00:00.000Z" } } }); // the date by language, never the id
  assert.ok(!JSON.stringify(state).includes("fish-1"));
  assert.deepEqual(state.profile.cloneLanguages.map((l) => l.code), ["en-IN", "hi-IN"]);
  assert.equal(state.profile.cloneLanguages[1]!.paragraph, cloneLanguage("hi-IN").paragraph);

  // #87: an English clone is kept next to the Hindi one (nothing deleted).
  assert.equal((await s.send("/api/voice/clone?provider=fish&consent=1&lang=en-IN")).status, 200);
  assert.deepEqual(s.calls.slice(1).map((c) => `${c.method} ${c.url}`), ["POST https://api.fish.audio/model"]);
  assert.deepEqual([s.store.cfg().video.clones.fish?.["hi-IN"]?.id, s.store.cfg().video.clones.fish?.["en-IN"]?.id], ["fish-1", "fish-2"]);
  // Record Hindi again: a new Hindi voice, and only the old Hindi one is deleted at Fish Audio.
  assert.equal((await s.send("/api/voice/clone?provider=fish&consent=1&lang=hi-IN")).status, 200);
  assert.deepEqual(s.calls.slice(2).map((c) => `${c.method} ${c.url}`), ["POST https://api.fish.audio/model", "DELETE https://api.fish.audio/model/fish-1"]);
  assert.deepEqual([s.store.cfg().video.clones.fish?.["hi-IN"]?.id, s.store.cfg().video.clones.fish?.["en-IN"]?.id], ["fish-3", "fish-2"]);
  // Removing one language keeps the other.
  const one = await s.send("/api/voice/remove?provider=fish&lang=hi-IN", "", "application/json");
  assert.match((await s.error(one)).message ?? "", /Your Hindi cloned voice is deleted at Fish Audio/);
  assert.equal(s.calls.at(-1)!.url, "https://api.fish.audio/model/fish-3");
  assert.deepEqual(Object.keys(s.store.cfg().video.clones.fish ?? {}), ["en-IN"]);
  assert.equal((await s.send("/api/voice/remove?provider=fish&lang=hinglish", "", "application/json")).status, 400);
});

test("clone: a provider failure is a 502 with advice, and nothing is saved", async (t) => {
  const s = await setup(t);
  s.failWith(401);
  const r = await s.send("/api/voice/clone?provider=sarvam&consent=1&lang=en-IN");
  assert.equal(r.status, 502);
  assert.match((await s.error(r)).error ?? "", /Sarvam refused the key/);
  assert.deepEqual(s.store.cfg().video.clones, {});
});

test("remove: deletes the voice at the provider and forgets it; nothing to remove is a 400", async (t) => {
  const s = await setup(t);
  await s.send("/api/voice/clone?provider=sarvam&consent=1&lang=hi-IN");
  assert.equal(s.calls[0]!.form!.get("language"), "hi-IN"); // S18.7: the language read in goes to Sarvam
  assert.ok(s.store.cfg().video.clones.sarvam?.["hi-IN"]);
  const r = await s.send("/api/voice/remove?provider=sarvam", "", "application/json");
  assert.equal(r.status, 200);
  assert.match((await s.error(r)).message ?? "", /deleted at Sarvam/);
  assert.equal(s.calls.at(-1)!.url, "https://api.sarvam.ai/voices/delete/svc-1");
  assert.deepEqual(s.store.cfg().video.clones, {});
  const again = await s.send("/api/voice/remove?provider=sarvam", "", "application/json");
  assert.equal(again.status, 400);
  assert.match((await s.error(again)).error ?? "", /no cloned voice at Sarvam/);
  assert.ok(existsSync(join(s.root, "config.json")));
});
