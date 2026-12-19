import assert from "node:assert/strict";
import { test } from "node:test";
import type { PublicBlock, PublicFeatures } from "@contract";
import { OPEN, current, defaultModel, defaultProvider, fixed, modelsOf, optionText, sectionTarget, visible, writerChoices, writerOfChoice } from "./features.ts";

const F: PublicFeatures = {
  sections: { apiKeys: false, telegramBot: false, audioSettings: true, cloneVoice: true } as PublicFeatures["sections"],
  voice: { providers: [{ id: "fish", label: "Fish Audio", default: true, models: [{ id: "s3-pro-free", label: "S3 Pro (free)", default: true, tag: "Most affordable" }] }] },
  writer: {
    providers: [
      { id: "claude", label: "Claude", default: true, models: [{ id: "haiku", label: "Haiku 5.5", default: true, tag: "Most affordable" }, { id: "sonnet", label: "Sonnet 5.5", default: false }] },
      { id: "openai", label: "OpenAI", default: false, models: [{ id: "gpt-6-luna", label: "GPT-6 Luna", default: true }] },
    ],
  },
  video: { providers: [{ id: "claude", label: "Claude", default: true, models: [{ id: "sonnet", label: "Sonnet 5.5", default: true }] }] },
  cloneProviders: ["fish"],
};

test("features: sections show unless hidden; defaults; models of a provider", () => {
  assert.deepEqual([visible(F, "apiKeys"), visible(F, "audioSettings"), visible(F, "ideas")], [false, true, true]);
  assert.equal(defaultProvider(F.writer)?.id, "claude");
  assert.deepEqual(modelsOf(F.writer, "claude").map((m) => m.id), ["haiku", "sonnet"]);
  assert.deepEqual(modelsOf(F.writer, "gemini"), []);
  assert.equal(defaultModel(F.writer, "openai"), "gpt-6-luna");
});

test("features: a saved choice that's no longer offered shows the default", () => {
  assert.equal(current(F.writer, "claude", "sonnet"), "sonnet");
  assert.equal(current(F.writer, "claude", "opus"), "haiku");
  assert.equal(current(F.voice, "fish", "s3-pro"), "s3-pro-free");
});

test("features: one option is fixed, more are a choice; the tag goes in the text", () => {
  assert.equal(fixed(modelsOf(F.voice, "fish"))?.id, "s3-pro-free");
  assert.equal(fixed(modelsOf(F.writer, "claude")), null);
  assert.equal(optionText({ label: "Haiku 5.5", tag: "Most affordable" }), "Haiku 5.5 (Most affordable)");
  assert.equal(optionText({ label: "Sonnet 5.5" }), "Sonnet 5.5");
});

test("features: a deep link to a hidden or unknown section goes nowhere", () => {
  assert.equal(sectionTarget(F, "audio"), "aset");
  assert.equal(sectionTarget(F, "telegram"), null);
  assert.equal(sectionTarget(F, "keys"), null);
  assert.equal(sectionTarget(OPEN, "ai"), null); // S19.9: the old Connections links go to the plain Profile
  assert.equal(sectionTarget(F, "nope"), null);
  assert.equal(sectionTarget(F, null), null);
});

test("writerChoices / writerOfChoice: every enabled writer model as provider:model (E23)", () => {
  const b = {
    providers: [
      { id: "claude", label: "Claude", default: true, models: [{ id: "haiku", label: "Haiku 5.5", default: true, tag: "Most affordable" }] },
      { id: "gemini", label: "Gemini", default: false, models: [{ id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", default: true }] },
    ],
  } as PublicBlock;
  assert.deepEqual(writerChoices(b), [
    { value: "claude:haiku", text: "Claude · Haiku 5.5 (Most affordable)" },
    { value: "gemini:gemini-3.5-flash-lite", text: "Gemini · Gemini 3.5 Flash-Lite" },
  ]);
  assert.deepEqual(writerOfChoice("gemini:gemini-3.5-flash-lite"), { provider: "gemini", model: "gemini-3.5-flash-lite" });
  assert.equal(writerOfChoice(""), undefined);
  assert.equal(writerOfChoice("claude:"), undefined);
});
