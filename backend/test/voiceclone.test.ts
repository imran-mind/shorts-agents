// Voice cloning (E18): the WAV checks, and the exact calls to Fish Audio and Sarvam (fetch mocked).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cloneVoice, deleteVoice } from "../src/lib/voiceclone.ts";
import { readWav, sliceWav } from "../src/lib/wav.ts";
import { wav } from "./wav-fixture.ts";

test("wav: reads a mono 16-bit file and its length; refuses other shapes with a plain reason", () => {
  assert.deepEqual(readWav(wav(25)), { sampleRate: 24_000, seconds: 25, dataOffset: 44, dataBytes: 1_200_000 });
  assert.throws(() => readWav(new TextEncoder().encode("not audio at all, just some text here to fill 44 bytes")), /isn't a WAV file/);
  const stereo = wav(1);
  new DataView(stereo.buffer).setUint16(22, 2, true);
  assert.throws(() => readWav(stereo), /must be mono/);
  const float = wav(1);
  new DataView(float.buffer).setUint16(20, 3, true);
  assert.throws(() => readWav(float), /16-bit PCM/);
  assert.throws(() => readWav(wav(1, 8000)), /16–48 kHz/);
  // A chunk the browser may add before the samples (e.g. LIST) is skipped.
  const plain = wav(2);
  const list = new Uint8Array([..."LIST"].map((c) => c.charCodeAt(0)).concat([3, 0, 0, 0, 1, 2, 3, 0]));
  const withList = new Uint8Array([...plain.subarray(0, 36), ...list, ...plain.subarray(36)]);
  assert.equal(readWav(withList).seconds, 2);
});

test("wav: the first seconds as a new file; a shorter file stays whole", () => {
  const cut = sliceWav(wav(40), 15);
  assert.equal(readWav(cut).seconds, 15);
  assert.equal(cut.byteLength, 44 + 15 * 24_000 * 2);
  assert.equal(readWav(sliceWav(wav(9), 15)).seconds, 9);
});

type Call = { url: string; method: string; headers: Record<string, string>; form?: FormData };
function fake(status: number, body: unknown) {
  const calls: Call[] = [];
  const f = (async (url: string, init: { method: string; headers: Record<string, string>; body?: FormData }) => {
    calls.push({ url, method: init.method, headers: init.headers, form: init.body });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const KEY = "secret-provider-key-0123456789";

test("clone: Fish Audio gets a private, fast-trained model with the recording and the transcript; its _id comes back", async () => {
  const s = fake(201, { _id: "fish-model-9", state: "trained" });
  const r = await cloneVoice("fish", wav(30), { key: KEY, title: "Shorts Agent · u-1", transcript: "Hello there.", language: "en-IN", fetch: s.f });
  assert.deepEqual(r, { id: "fish-model-9" });
  const c = s.calls[0]!;
  assert.deepEqual([c.url, c.method, c.headers.authorization], ["https://api.fish.audio/model", "POST", `Bearer ${KEY}`]);
  const f = c.form!;
  assert.deepEqual(
    ["type", "title", "train_mode", "visibility", "texts"].map((k) => f.get(k)),
    ["tts", "Shorts Agent · u-1", "fast", "private", "Hello there."],
  );
  const file = f.get("voices") as File;
  assert.equal(file.type, "audio/wav");
  assert.equal(readWav(new Uint8Array(await file.arrayBuffer())).seconds, 30); // the whole recording
});

test("clone: Sarvam gets the first 15 s, a name and the language; data.voice_id comes back", async () => {
  const s = fake(200, { data: { voice_id: "svc-42", transcript: "…" } });
  assert.deepEqual(await cloneVoice("sarvam", wav(40), { key: KEY, title: "Shorts Agent · u-1", language: "hi-IN", fetch: s.f }), { id: "svc-42" });
  const c = s.calls[0]!;
  assert.deepEqual([c.url, c.headers["api-subscription-key"]], ["https://api.sarvam.ai/voices/create", KEY]);
  assert.deepEqual([c.form!.get("name"), c.form!.get("language")], ["Shorts Agent · u-1", "hi-IN"]);
  assert.equal(readWav(new Uint8Array(await (c.form!.get("file") as File).arrayBuffer())).seconds, 15);
});

test("clone: failures are advice, never the key", async () => {
  const cases: [number, unknown, RegExp][] = [
    [401, { message: "Invalid token" }, /Fish Audio refused the key: check it in Profile → Audio settings/],
    [402, {}, /no credit left/],
    [429, {}, /busy/],
    [400, { message: "audio too short" }, /couldn't clone the voice \(HTTP 400\): audio too short/],
  ];
  for (const [status, body, want] of cases) {
    const e = await cloneVoice("fish", wav(30), { key: KEY, title: "t", language: "en-IN", fetch: fake(status, body).f }).catch((x: Error) => x);
    assert.match((e as Error).message, want);
    assert.ok(!(e as Error).message.includes(KEY));
  }
  const noId = await cloneVoice("sarvam", wav(30), { key: KEY, title: "t", language: "en-IN", fetch: fake(200, { data: {} }).f }).catch((x: Error) => x);
  assert.match((noId as Error).message, /sent no id back/);
  const down = (async () => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;
  await assert.rejects(cloneVoice("fish", wav(30), { key: KEY, title: "t", language: "en-IN", fetch: down }), /Couldn't reach Fish Audio/);
});

test("delete: each provider's DELETE with its own auth; already gone counts as deleted", async () => {
  const fish = fake(200, {});
  await deleteVoice("fish", "m 1", { key: KEY, fetch: fish.f });
  assert.deepEqual([fish.calls[0]!.url, fish.calls[0]!.method, fish.calls[0]!.headers.authorization], ["https://api.fish.audio/model/m%201", "DELETE", `Bearer ${KEY}`]);
  const sarvam = fake(404, {});
  await deleteVoice("sarvam", "svc-1", { key: KEY, fetch: sarvam.f });
  assert.equal(sarvam.calls[0]!.url, "https://api.sarvam.ai/voices/delete/svc-1");
  await assert.rejects(deleteVoice("sarvam", "svc-1", { key: KEY, fetch: fake(403, {}).f }), /Sarvam refused the key/);
});
