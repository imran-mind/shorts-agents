// S18.7: the recording languages and their paragraphs, and the language saved with a clone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CLONE_LANGUAGE_CODES, CLONE_LANGUAGES, cloneLanguage, cloneLanguageFor, isCloneLanguage } from "../src/lib/clonescripts.ts";
import { configSchema } from "../src/lib/schemas.ts";

test("clone languages: one entry per code, each with a paragraph long enough to read for 30–60 s", () => {
  assert.deepEqual(CLONE_LANGUAGES.map((l) => l.code), [...CLONE_LANGUAGE_CODES]);
  for (const l of CLONE_LANGUAGES) {
    assert.equal(cloneLanguage(l.code), l);
    const words = l.paragraph.split(/\s+/).length;
    assert.ok(words >= 70 && words <= 140, `${l.code}: ${words} words`);
    assert.match(l.paragraph, /\?/, `${l.code} has a question`);
    assert.match(l.paragraph, /!/, `${l.code} has an exclamation`);
  }
  assert.ok(isCloneLanguage("hi-IN") && !isCloneLanguage("hinglish") && !isCloneLanguage(null));
  assert.equal(cloneLanguageFor("hinglish"), "hi-IN");
  assert.equal(cloneLanguageFor("english"), "en-IN");
});

test("the Hindi paragraph is Devanagari with the sounds a clone needs, and no Roman letters", () => {
  const hi = cloneLanguage("hi-IN");
  assert.equal(hi.script, "Devanagari");
  assert.equal(hi.htmlLang, "hi");
  assert.doesNotMatch(hi.paragraph, /[A-Za-z]/);
  // Aspirated, retroflex, flapped and nasal sounds, and the nukta.
  for (const sound of ["ख", "घ", "छ", "झ", "ठ", "ढ", "थ", "ध", "फ", "भ", "ट", "ड", "ण", "ड़", "ं", "ँ", "ज़"]) assert.ok(hi.paragraph.includes(sound), sound);
  // Gender-neutral: no first-person verb endings.
  assert.doesNotMatch(hi.paragraph, /रहा हूँ|रही हूँ/);
});

test("a clone saved before S18.7 has no language and loads as English", () => {
  const video = configSchema.shape.video.parse({
    project: "./video", engine: "fish", voice: "v", kokoroVoice: "k", hinglishVoice: "h", maxFixRounds: 2,
    clones: { fish: { id: "m-1", at: "a", consentAt: "a" }, sarvam: { id: "s-1", at: "b", consentAt: "b", language: "hi-IN" } },
  });
  assert.equal(video.clones.fish?.language, "en-IN");
  assert.equal(video.clones.sarvam?.language, "hi-IN");
  assert.equal(configSchema.shape.video.safeParse({ project: "./video", engine: "fish", voice: "v", kokoroVoice: "k", hinglishVoice: "h", maxFixRounds: 2, clones: { fish: { id: "m", at: "a", consentAt: "a", language: "hinglish" } } }).success, false);
});
