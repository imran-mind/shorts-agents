// S45.5 (#159): defaults, what an old user keeps, and refused values.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { appSettings, appSettingsInputSchema, POST_LANGUAGES } from "../src/lib/appsettings.ts";
import { configSchema } from "../src/lib/schemas.ts";
import { ROOT } from "../src/lib/store.ts";

const base = () => configSchema.parse(JSON.parse(readFileSync(join(ROOT, "config.json"), "utf8")));

test("a new user: defaults with no question, the browser's language, nothing Indian", () => {
  const cfg = { ...base(), niche: "", audience: "" };
  const s = appSettings(cfg, "pt-BR");
  assert.deepEqual([s.postLanguage, s.timeZone, s.clock, s.plan.time, s.usualTimes.length, s.video.seconds, s.video.captions], ["pt", "auto", "12", "19:00", 3, 60, "box"]);
  assert.equal(appSettings(cfg, "xx").postLanguage, "en");
  assert.equal(POST_LANGUAGES.length, 19);
});

test("an old user keeps what they saved; a saved app setting wins", () => {
  const cfg = base();
  const s = appSettings(cfg, "fr");
  assert.deepEqual([s.postLanguage, s.audience, s.video.seconds], ["hinglish", cfg.audience, cfg.script.targetSeconds]);
  assert.equal(appSettings({ ...cfg, app: { postLanguage: "de" } }).postLanguage, "de");
});

test("wrong values are refused", () => {
  for (const bad of [{ postLanguage: "xx" }, { timeZone: "Mars/Base" }, { clock: "13" }, { usualTimes: ["25:00"] }, { tone: ["a", "b", "c", "d", "e", "f"] }, { other: 1 }]) assert.equal(appSettingsInputSchema.safeParse(bad).success, false, JSON.stringify(bad));
});
