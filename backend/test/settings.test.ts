import { snapshotFor } from "../src/lib/templates.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkScript, scriptShape } from "../src/lib/scriptCheck.ts";
import { applyProfile, profileInputSchema, applySettings, LEGACY_SHAPE, languageRule, pinSettings, settingsInputSchema, settingsOf, VOICES } from "../src/lib/settings.ts";
import { configSchema } from "../src/lib/schemas.ts";

const cfg = (language: "english" | "hinglish", targetSeconds: number) => ({
  language,
  script: { targetSeconds, wordsPerSecond: { english: 2.6, hinglish: 3.2 }, maxRewrites: 2 },
});

test("scriptShape: words and lines grow with the length; the twist sits ~60% in", () => {
  assert.deepEqual(scriptShape(10, 2.6), { minWords: 23, maxWords: 29, minLines: 3, maxLines: 4, twistLine: 2 });
  assert.deepEqual(scriptShape(55, 2.6), { minWords: 129, maxWords: 157, minLines: 11, maxLines: 16, twistLine: 8 });
  assert.deepEqual(scriptShape(170, 2.6), { minWords: 398, maxWords: 486, minLines: 34, maxLines: 49, twistLine: 24 });
  for (const s of [10, 15, 20, 30, 45, 55, 60, 75, 90, 120, 150, 170]) {
    const sh = scriptShape(s, 2.6);
    assert.ok(sh.minLines >= 3 && sh.maxLines > sh.minLines && sh.minWords < sh.maxWords, `${s}s`);
    assert.ok(sh.twistLine > 0 && sh.twistLine < sh.maxLines, `${s}s twist`);
    // Every line fits the 22-word cap at the top of the range.
    assert.ok(sh.maxWords / sh.minLines <= 22, `${s}s fits`);
  }
});

test("checkScript uses the shape's line limits", () => {
  const lines = ["You think this works, right? Does it?", "It does.", "and that is why"];
  const shape = scriptShape(10, 2.6);
  assert.match(checkScript({ slug: "a-b", title: "T", lines }, shape).join(), /spoken words; it must have 23 to 29/);
  assert.match(checkScript({ slug: "a-b", title: "T", lines: lines.slice(0, 2) }, shape).join(), /2 lines; it must have 3 to 4/);
});

test("settings: the script step pins them; later changes don't touch that run; old runs keep the old limits", () => {
  const run: Record<string, unknown> = {};
  assert.deepEqual(settingsOf(run, cfg("hinglish", 30)).language, "hinglish"); // nothing pinned yet: today's config
  pinSettings(run, cfg("hinglish", 30));
  assert.deepEqual(run.settings, { language: "hinglish", targetSeconds: 30 });
  run.script = { lines: [] };
  const later = settingsOf(run, cfg("english", 90));
  assert.deepEqual([later.language, later.shape.minWords, later.legacy], ["hinglish", 86, false]); // 30 s × 3.2 words/s − 10%

  const old = settingsOf({ script: { lines: [] } }, cfg("hinglish", 30));
  assert.deepEqual([old.language, old.shape, old.legacy], ["english", LEGACY_SHAPE, true]);
});

test("settings input: presets and the two languages only", () => {
  assert.ok(settingsInputSchema.safeParse({ language: "hinglish" }).success);
  assert.ok(settingsInputSchema.safeParse({ targetSeconds: 170 }).success);
  for (const bad of [{}, { targetSeconds: 25 }, { targetSeconds: 180 }, { language: "hindi" }, { language: "english", x: 1 }])
    assert.equal(settingsInputSchema.safeParse(bad).success, false, JSON.stringify(bad));

  const raw: Record<string, unknown> = { language: "english", script: { targetSeconds: 55, wordsPerSecond: { english: 2.6, hinglish: 3.2 }, maxRewrites: 2 } };
  applySettings(raw, { targetSeconds: 90 });
  assert.deepEqual(raw, { language: "english", script: { targetSeconds: 90, wordsPerSecond: { english: 2.6, hinglish: 3.2 }, maxRewrites: 2 } });
});

test("languageRule: Hinglish is Roman script with English tech terms", () => {
  assert.match(languageRule("hinglish"), /Roman script only \(never Devanagari\)/);
  assert.match(languageRule("hinglish"), /Tech terms, code and product names stay in English/);
  assert.equal(languageRule("english"), "Write everything viewers hear or see in simple English.");
});

test("voices: only the listed ones; saved under video", () => {
  assert.ok(settingsInputSchema.safeParse({ voice: "en-IN-Chirp3-HD-Charon" }).success);
  assert.ok(settingsInputSchema.safeParse({ hinglishVoice: "hi-IN-Chirp3-HD-Orus" }).success);
  for (const bad of [{ voice: "hi-IN-Chirp3-HD-Orus" }, { hinglishVoice: "en-IN-Chirp3-HD-Fenrir" }, { voice: "af_heart" }])
    assert.equal(settingsInputSchema.safeParse(bad).success, false, JSON.stringify(bad));
  assert.ok(VOICES.english.every((v) => v.startsWith("en-IN-")) && VOICES.hinglish.every((v) => v.startsWith("hi-IN-")));

  const raw: Record<string, unknown> = { video: { engine: "google", voice: "en-IN-Chirp3-HD-Fenrir", hinglishVoice: "hi-IN-Chirp3-HD-Fenrir" } };
  applySettings(raw, { voice: "en-IN-Chirp3-HD-Puck", hinglishVoice: "hi-IN-Chirp3-HD-Charon" });
  assert.deepEqual(raw.video, { engine: "google", voice: "en-IN-Chirp3-HD-Puck", hinglishVoice: "hi-IN-Chirp3-HD-Charon" });
});

test("engines: voice engine and video engine from their lists", () => {
  assert.ok(settingsInputSchema.safeParse({ engine: "kokoro", renderer: "remotion" }).success);
  for (const bad of [{ engine: "elevenlabs" }, { renderer: "ffmpeg" }]) assert.equal(settingsInputSchema.safeParse(bad).success, false, JSON.stringify(bad));
  const raw: Record<string, unknown> = { video: { engine: "google", voice: "v" } };
  applySettings(raw, { engine: "kokoro", renderer: "remotion" });
  assert.deepEqual(raw.video, { engine: "kokoro", voice: "v", renderer: "remotion" });
});

test("engines (E18): Fish Audio and Sarvam, and the Fish model from its list", () => {
  for (const ok of [{ engine: "fish" }, { engine: "sarvam" }, { fishModel: "s3-pro-free" }, { engine: "fish", fishModel: "s2.1-pro" }])
    assert.ok(settingsInputSchema.safeParse(ok).success, JSON.stringify(ok));
  for (const bad of [{ fishModel: "s2.1-pro-free" }, { fishModel: "gpt" }, { clones: {} }]) assert.equal(settingsInputSchema.safeParse(bad).success, false, JSON.stringify(bad));
  const raw: Record<string, unknown> = { video: { engine: "google", clones: { fish: { id: "m", at: "a", consentAt: "c" } } } };
  applySettings(raw, { engine: "fish", fishModel: "s3-pro" });
  assert.deepEqual(raw.video, { engine: "fish", fishModel: "s3-pro", clones: { fish: { id: "m", at: "a", consentAt: "c" } } }); // the clone is kept
  // A config written before E18 still parses: no Fish model or clones yet.
  const video = configSchema.shape.video.parse({ project: "./video", engine: "google", voice: "v", kokoroVoice: "k", hinglishVoice: "h", maxFixRounds: 2 });
  assert.deepEqual([video.fishModel, video.clones], ["s3-pro-free", {}]);
});

test("profile sections: validated one at a time; other config keys kept", () => {
  const ok = (v: unknown) => profileInputSchema.safeParse(v).success;
  const channel = { channel: "Imran", handle: "imran0404", niche: "Tech", audience: "Engineers", description: "Short videos." };
  assert.ok(ok({ section: "channel", values: channel }));
  assert.equal(ok({ section: "channel", values: { ...channel, niche: " " } }), false);
  assert.equal(ok({ section: "channel", values: { ...channel, description: "x".repeat(2001) } }), false);
  assert.equal(ok({ section: "channel", values: { ...channel, extra: 1 } }), false);
  assert.equal(ok({ section: "channel", values: { ...channel, handle: "my handle" } }), false);
  assert.ok(ok({ section: "posting", values: { schedule: ["Fri 19:00", "Mon 07:30"], timezone: "Asia/Kolkata" } }));
  for (const bad of [{ schedule: [], timezone: "UTC" }, { schedule: ["Mon 7pm"], timezone: "UTC" }, { schedule: ["Mon 19:00", "Mon 19:00"], timezone: "UTC" }, { schedule: ["Mon 19:00"], timezone: "Mars/Base" }])
    assert.equal(ok({ section: "posting", values: bad }), false, JSON.stringify(bad));
  assert.equal(ok({ section: "comments", values: { guideKeyword: "GUIDE", guideLink: "", voice: "x" } }), false); // S19.6
  assert.equal(ok({ section: "secrets", values: {} }), false);

  const raw: Record<string, unknown> = { channel: "old", language: "english", publish: { schedule: ["Mon 19:00"], timezone: "UTC", requireApproval: true } };
  applyProfile(raw, { section: "channel", values: channel });
  assert.deepEqual([raw.channel, raw.handle, raw.language], ["Imran", "@imran0404", "english"]);
  applyProfile(raw, { section: "posting", values: { schedule: ["Fri 19:00", "Mon 07:30", "Mon 19:00"], timezone: "Asia/Kolkata" } });
  assert.deepEqual(raw.publish, { schedule: ["Mon 07:30", "Mon 19:00", "Fri 19:00"], timezone: "Asia/Kolkata", requireApproval: true });
});

test("E42: the look of the AI pictures is a setting with checked values", () => {
  const ok = settingsInputSchema.safeParse({ template: "ai-faceless-story", visualStyle: "anime" });
  assert.ok(ok.success);
  assert.equal(settingsInputSchema.safeParse({ visualStyle: "retro" }).success, false, "only the four looks");
  const raw: Record<string, unknown> = { video: { engine: "google" } };
  applySettings(raw, ok.data!);
  assert.deepEqual(raw.video, { engine: "google", visualStyle: "anime" });
  assert.deepEqual(raw.template, { category: null, id: "ai-faceless-story" });
});

test("E42: an AI faceless story of 45 s or more has at least 12 lines; short ones and other templates keep their shape", () => {
  const shapeAt = (seconds: number, template?: string) => {
    const run: Record<string, unknown> = template ? { template: snapshotFor({ video: template }) } : {};
    pinSettings(run, cfg("english", seconds));
    const { minLines, maxLines } = settingsOf(run, cfg("english", seconds)).shape;
    return [minLines, maxLines];
  };
  assert.deepEqual(shapeAt(55), [11, 16]);
  assert.deepEqual(shapeAt(55, "ai-faceless-story"), [12, 16]);
  assert.deepEqual(shapeAt(45, "ai-faceless-story"), [12, 13]);
  assert.deepEqual(shapeAt(15, "ai-faceless-story"), [4, 4]);
  assert.deepEqual(shapeAt(90, "ai-faceless-story"), [18, 26]);
});

test("S42.5: a Hinglish script for the free Kokoro voice gets fewer words, so the video keeps its length", () => {
  const words = (language: "english" | "hinglish", kokoro: boolean) => {
    const run: Record<string, unknown> = {};
    pinSettings(run, cfg(language, 55), kokoro);
    const { minWords, maxWords } = settingsOf(run, cfg(language, 55)).shape;
    return [minWords, maxWords];
  };
  assert.deepEqual(words("hinglish", true), [131, 160]);
  assert.deepEqual(words("hinglish", false), [158, 194]);
  assert.deepEqual(words("english", true), words("english", false));
});
