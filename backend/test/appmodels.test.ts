import assert from "node:assert/strict";
import { test } from "node:test";
import { appModels } from "../src/lib/appmodels.ts";
import { loadFeatures } from "../src/lib/features.ts";

test("E58 S58.6: quick choices, own mix, language warning, a model turned off", () => {
  const f = structuredClone(loadFeatures());
  f.sections.voicePicker = { visible: true };
  f.ai.writer.providers.claude!.models.opus!.enabled = true;
  const env = { ANTHROPIC_API_KEY: "a", FISH_AUDIO_API_KEY: "b" };
  const es = { code: "es", name: "Spanish" };
  const got = appModels(f, env, { writer: "claude/haiku", voice: "fish/s3-pro-free" }, es);
  assert.equal(got.quick.best.writer, "claude/opus");
  assert.equal(got.quick.fast.voice, "kokoro/kokoro-82m");
  assert.equal(got.mix, "balanced");
  assert.equal(got.warning, null);
  assert.ok(!got.writers.some((w) => w.id.startsWith("openai/") || w.id === "claude/sonnet"));
  const own = appModels(f, env, { writer: "claude/opus", voice: "kokoro/kokoro-82m" }, es);
  assert.equal(own.mix, null);
  assert.equal(own.warning, "This voice does not speak Spanish. Pick another voice.");
  assert.ok(!appModels(f, { ...env, MODELS_HIGH_BY_PLAN: "true" }, got.picked, es).writers.some((w) => w.id === "claude/opus"));
});
