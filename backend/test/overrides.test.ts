// E37 (issue #84): admin override > the user's own choice > the feature config's default.
import assert from "node:assert/strict";
import { test } from "node:test";
import { allowed, defaultChoices, loadFeatures, pick, setAdminAllow, staleChoices } from "../src/lib/features.ts";
import { allowListOf, resolveUserModels, voiceOf, withOverrides } from "../src/lib/overrides.ts";

const f = loadFeatures(); // the real file: some models are off for everyone
const own = () => ({ ...defaultChoices(f), adminOverrides: undefined as undefined | Record<string, { provider: string; model: string; by: string; at: string }> });
const by = { by: "boss@example.com", at: "2026-12-19T10:00:00.000Z" };

test("resolveUserModels: default, the user's choice, the admin's override, and an override no longer in the config", () => {
  const c = own();
  assert.equal(resolveUserModels(c, f).llm.source, "default");
  c.llm = { ...c.llm, provider: "openai" };
  assert.deepEqual([resolveUserModels(c, f).llm.source, resolveUserModels(c, f).llm.provider], ["user", "openai"]);
  c.adminOverrides = { llm: { provider: "gemini", model: "gemini-3.5-flash-lite", ...by } };
  assert.deepEqual(resolveUserModels(c, f).llm, { provider: "gemini", model: "gemini-3.5-flash-lite", source: "admin" });
  c.adminOverrides = { llm: { provider: "gemini", model: "gone-model", ...by } };
  assert.deepEqual(resolveUserModels(c, f).llm, { provider: "openai", model: pick("writer", "openai", c.llm.openaiModel, f).model, source: "user", invalid: true });
});

test("withOverrides writes the override where the agents read it; the user's own config is untouched", () => {
  const c = own();
  c.adminOverrides = { llm: { provider: "claude", model: "sonnet", ...by }, audio: { provider: "kokoro", model: "kokoro-82m", ...by } };
  const v = withOverrides(c, f);
  assert.deepEqual([v.llm.provider, v.models.text, v.video.engine], ["claude", "sonnet", "kokoro"]);
  assert.equal(c.models.text, defaultChoices(f).models.text);
  assert.equal(withOverrides(own(), f).llm.provider, defaultChoices(f).llm.provider);
});

test("a turned-off model assigned by the owner is allowed only in that user's job; staleChoices never 'fixes' an override", () => {
  assert.equal(allowed("writer", "claude", "sonnet", f), false); // off for everyone in features.yml
  const c = own();
  c.adminOverrides = { llm: { provider: "claude", model: "sonnet", ...by } };
  assert.deepEqual(staleChoices(c, f), []); // the user's own choices are fine; the override isn't among them
  setAdminAllow(allowListOf(c.adminOverrides as never, f));
  try {
    assert.equal(allowed("writer", "claude", "sonnet", f), true);
    assert.deepEqual(pick("writer", "claude", "sonnet", f), { provider: "claude", model: "sonnet" });
  } finally {
    setAdminAllow([]);
  }
  assert.equal(pick("writer", "claude", "sonnet", f).model, "haiku");
});

test("voiceOf: a run keeps the voice model it started with", () => {
  assert.deepEqual(voiceOf({ engine: "fish", fishModel: "s3-pro-free" }, {}), { engine: "fish", fishModel: "s3-pro-free" });
  assert.deepEqual(voiceOf({ engine: "fish", fishModel: "s3-pro-free" }, { voiceModel: { engine: "kokoro" } }), { engine: "kokoro", fishModel: "s3-pro-free" });
});

test("issue #104: with the voice picker hidden every user speaks with the default voice; the owner's override still wins; the saved choice is kept", async () => {
  const { settingsSections } = await import("../src/api/server.ts");
  assert.equal(f.sections.voicePicker.visible, false); // the real file: the simple Audio settings
  const c = own();
  c.video = { ...c.video, engine: "kokoro" };
  const v = withOverrides(c, f);
  assert.deepEqual([v.video.engine, v.video.fishModel], ["fish", pick("voice", "fish", undefined, f).model]);
  assert.equal(c.video.engine, "kokoro"); // kept: showing the picker again brings it back
  assert.equal(resolveUserModels(c, f).audio.provider, "fish");
  c.adminOverrides = { audio: { provider: "kokoro", model: "kokoro-82m", ...by } };
  assert.equal(withOverrides(c, f).video.engine, "kokoro");
  assert.equal(resolveUserModels(c, f).audio.source, "admin");
  const open = { ...f, sections: { ...f.sections, voicePicker: { visible: true } } };
  assert.equal(withOverrides({ ...c, adminOverrides: undefined }, open).video.engine, "kokoro");
  // Saving a voice provider or model needs the picker; the clone screen's settings don't.
  assert.ok(settingsSections({ engine: "fish" }).includes("voicePicker"));
  assert.ok(settingsSections({ fishModel: "s3-pro-free" }).includes("voicePicker"));
  assert.deepEqual(settingsSections({ language: "english" }), ["videoSettings"]);
});

test("admin video model (#95 follow-up): an override applies over the config default, even a model off for everyone; a stale one is ignored", () => {
  const c = own();
  c.adminOverrides = { video: { provider: "claude", model: "opus", ...by } };
  assert.equal(withOverrides(c, f).models.video, "opus");
  assert.deepEqual(resolveUserModels(c, f).video, { provider: "claude", model: "opus", source: "admin" });
  assert.deepEqual(allowListOf(c.adminOverrides, f).map((x) => [x.id, x.model]), [["video", "opus"]]);
  c.adminOverrides = { video: { provider: "claude", model: "gone-model", ...by } };
  assert.equal(withOverrides(c, f).models.video, defaultChoices(f).models.video);
  assert.deepEqual(resolveUserModels(c, f).video, { provider: "claude", model: defaultChoices(f).models.video, source: "default", invalid: true });
});
