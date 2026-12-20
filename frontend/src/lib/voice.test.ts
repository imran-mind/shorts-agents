import assert from "node:assert/strict";
import { test } from "node:test";
import type { CloneLanguage, Connections } from "@contract";
import { canClone, defaultCloneLanguage, ENGINE_NEEDS, hasClone, readingTime, sarvamChoice, sarvamGroups, sarvamLabel, simpleVoiceNow, voiceNow } from "./voice.ts";
import { clock, encodeWav, level, resample } from "./wav.ts";

const none: Connections = { youtubeKey: false, youtubeLogin: false, telegram: false, googleVoice: false, fishVoice: false, sarvamVoice: false, falImages: false };

test("voice now: the voice new videos really get, and what's missing for the one picked", () => {
  assert.deepEqual(voiceNow("kokoro", none, {}), { on: false, short: "Free Kokoro voice", text: "Free Kokoro voice" });
  assert.deepEqual(voiceNow("google", none, {}), { on: false, short: "Free Kokoro voice", text: "Free Kokoro voice: add your Google key" });
  assert.deepEqual(voiceNow("google", { ...none, googleVoice: true }, {}), { on: true, short: "Google voice", text: "Google voice" });
  assert.equal(voiceNow("fish", none, {}).text, "Free Kokoro voice: add your Fish Audio key");
  assert.equal(voiceNow("fish", { ...none, fishVoice: true }, {}).text, "Free Kokoro voice: record your voice for Fish Audio");
  assert.deepEqual(voiceNow("fish", { ...none, fishVoice: true }, { fish: { "en-IN": { at: "x" } } }), { on: true, short: "Your own voice", text: "Your own voice (Fish Audio)" });
  assert.deepEqual(voiceNow("sarvam", { ...none, sarvamVoice: true }, { fish: { "hi-IN": { at: "x" } } }).on, false); // the clone must be at that provider
  assert.equal(voiceNow("unknown", none, {}).text, "Free Kokoro voice");
  assert.equal(ENGINE_NEEDS.kokoro.key, null);
});

test("can clone: consent first, then long enough, not too long", () => {
  const lim = { min: 20, max: 120 };
  assert.match(canClone(40, false, lim) ?? "", /Tick the box/);
  assert.equal(canClone(12.7, true, lim), "Keep reading: at least 20 seconds (now 12)");
  assert.match(canClone(130, true, lim) ?? "", /at most 120/);
  assert.equal(canClone(35, true, lim), null);
  // Issue #87: a recording read in English can't be sent once Hindi is picked; switching back allows it again.
  assert.equal(canClone(35, true, lim, { label: "English" }, { label: "हिन्दी (Hindi)" }), "Your recording is in English: record again using the हिन्दी (Hindi) script");
  assert.equal(canClone(35, true, lim, { label: "English" }, { label: "English" }), null);
});

test("wav: resampled to 24 kHz, 16-bit mono with a correct header, clipped", () => {
  const second = new Float32Array(48_000).fill(0.5);
  const r = resample([second.subarray(0, 24_000), second.subarray(24_000)], 48_000);
  assert.equal(r.length, 24_000);
  assert.ok(Math.abs(r[100]! - 0.5) < 1e-6);
  assert.equal(resample([new Float32Array([1, 2])], 24_000).length, 2); // same rate: just joined

  const w = encodeWav(new Float32Array([0, 1, -1, 2]));
  const v = new DataView(w.buffer);
  const tag = (at: number) => String.fromCharCode(...w.subarray(at, at + 4));
  assert.deepEqual([tag(0), tag(8), tag(12), tag(36)], ["RIFF", "WAVE", "fmt ", "data"]);
  assert.deepEqual([v.getUint16(20, true), v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true), v.getUint32(40, true)], [1, 1, 24_000, 16, 8]);
  assert.deepEqual([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true), v.getInt16(50, true)], [0, 32767, -32768, 32767]);
});

test("level and clock", () => {
  assert.equal(level(new Float32Array()), 0);
  assert.equal(level(new Float32Array(10).fill(0.5)), 1); // loud speech fills the meter
  assert.ok(Math.abs(level(new Float32Array(10).fill(0.1)) - 0.4) < 1e-6);
  assert.deepEqual([clock(0), clock(9.9), clock(83.4)], ["0:00", "0:09", "1:23"]);
});

test("Sarvam voices (S18.6): labels, groups by language, and a built-in voice needs only the key", () => {
  assert.equal(sarvamLabel("shubh_en_narration"), "Shubh · narration");
  assert.equal(sarvamLabel("simran_enhi_banking_expressive"), "Simran · banking expressive");
  assert.equal(sarvamLabel("clone"), "Your cloned voice");
  const hi = sarvamGroups("hinglish", ["ritu_hi_reels", "shubh_enhi_ads", "aayan_hi_conversational", "ishita_enhi_companion"]);
  assert.deepEqual(hi, [
    { label: "Sarvam voices · Hindi–English mix", ids: ["ishita_enhi_companion", "shubh_enhi_ads"] },
    { label: "Sarvam voices · Hindi", ids: ["aayan_hi_conversational", "ritu_hi_reels"] },
  ]);
  assert.deepEqual(sarvamGroups("english", ["varun_en_ads", "aditi_en_stories"]), [{ label: "Sarvam voices · English (India)", ids: ["aditi_en_stories", "varun_en_ads"] }]);

  const key = { ...none, sarvamVoice: true };
  assert.deepEqual(voiceNow("sarvam", key, {}, "ritu_en_reels"), { on: true, short: "Sarvam voice", text: "Sarvam voice Ritu · reels" });
  assert.equal(voiceNow("sarvam", none, {}, "ritu_en_reels").text, "Free Kokoro voice: add your Sarvam key");
  assert.equal(voiceNow("sarvam", key, {}, "clone").text, "Free Kokoro voice: record your voice for Sarvam");
  assert.equal(voiceNow("sarvam", key, { sarvam: { "hi-IN": { at: "x" } } }, "clone").short, "Your own voice");
  assert.equal(sarvamChoice({ language: "hinglish", sarvamVoice: "a", sarvamHinglishVoice: "b" }), "b");
});

test("narration language (#87): the last pick, else this provider's one clone, else Hindi for Hinglish, else the first", () => {
  const lang = (code: CloneLanguage["code"]): CloneLanguage => ({ code, label: code, script: code === "hi-IN" ? "Devanagari" : "Latin", htmlLang: code.slice(0, 2), paragraph: code, seconds: 40, tips: [] });
  const both = [lang("en-IN"), lang("hi-IN")];
  assert.equal(defaultCloneLanguage(both, "english", {}, null), "en-IN");
  assert.equal(defaultCloneLanguage(both, "hinglish", {}, null), "hi-IN");
  assert.equal(defaultCloneLanguage(both, "english", { "hi-IN": { at: "x" } }, null), "hi-IN"); // the clone's language
  assert.equal(defaultCloneLanguage(both, "hinglish", { "en-IN": { at: "x" }, "hi-IN": { at: "y" } }, null), "hi-IN");
  assert.equal(defaultCloneLanguage(both, "hinglish", { "hi-IN": { at: "x" } }, "en-IN"), "en-IN"); // the last pick wins
  assert.equal(defaultCloneLanguage(both, "english", {}, "ta-IN"), "en-IN"); // a pick no longer offered is ignored
  assert.equal(defaultCloneLanguage([lang("en-IN")], "hinglish", {}, null), "en-IN");
  assert.equal(defaultCloneLanguage([], "english", {}, null), undefined);
  assert.equal(hasClone({}), false);
  assert.equal(hasClone({ "en-IN": { at: "x" } }), true);
  assert.equal(readingTime(40), "about 40 seconds");
  assert.equal(readingTime(65), "about 1 min 5 s");
});
test("simple voice now (issue #104): plain words, no provider or model names", () => {
  const fish = { ...none, fishVoice: true };
  assert.deepEqual(simpleVoiceNow("fish", fish, { fish: { "en-IN": { at: "x" } } }), { on: true, text: "Your own voice" });
  assert.deepEqual(simpleVoiceNow("fish", fish, {}), { on: false, text: "A free standard voice, until you record your voice below" });
  assert.equal(simpleVoiceNow("fish", none, { fish: { "en-IN": { at: "x" } } }).on, false); // no key on the site: the free voice
  assert.deepEqual(simpleVoiceNow("kokoro", none, {}), { on: false, text: "A free standard voice" });
  assert.deepEqual(simpleVoiceNow("google", { ...none, googleVoice: true }, {}), { on: true, text: "A voice chosen for your account" });
  for (const e of ["fish", "kokoro", "google", "sarvam"]) assert.doesNotMatch(simpleVoiceNow(e, fish, {}).text, /Fish|Kokoro|Google|Sarvam|S3/);
});
