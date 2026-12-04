import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createPrompts } from "../src/lib/prompts.ts";
import { ROOT } from "../src/lib/store.ts";

const profile: { channel: string; handle: string; niche: string; description: string; audience: string; language: "english" | "hinglish" } = { channel: "Chan", handle: "@chan", niche: "Tech", description: "Explains things", audience: "Everyone", language: "english" };

/** A prompt loader over a temp folder holding `files` plus the real _channel.md. */
function loader(t: TestContext, files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "shorts-prompts-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  copyFileSync(join(ROOT, "prompts", "_channel.md"), join(dir, "_channel.md"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, `${name}.md`), text);
  return createPrompts(dir, () => profile);
}

test("replaces every placeholder, allows spaces, numbers and unused vars", (t) => {
  const prompt = loader(t, { a: "{{topic}} in {{ max }} words.\r\n{{topic}}!\r\n" });
  assert.equal(prompt("a", { topic: "GPS", max: 210, unused: "x" }), "GPS in 210 words.\nGPS!");
});

test("values are inserted literally", (t) => {
  const prompt = loader(t, { a: "<{{v}}>" });
  assert.equal(prompt("a", { v: "$& $1 {{other}}" }), "<$& $1 {{other}}>");
});

test("an empty string is a value; missing ones are all named in the error", (t) => {
  const prompt = loader(t, { a: "{{ok}}{{topci}} {{two words}} {{toString}}" });
  assert.throws(() => prompt("a", { ok: "", topic: "GPS" }), /a\.md has no value for: \{\{topci\}\}, \{\{two words\}\}, \{\{toString\}\}/);
});

test("{{channel_profile}} includes the filled _channel.md", (t) => {
  const prompt = loader(t, { a: "Profile:\n{{channel_profile}}\nEnd" });
  assert.equal(
    prompt("a"),
    "Profile:\nChannel: Chan (@chan)\nNiche: Tech\nWhat every video does: Explains things\nAudience: Everyone\nLanguage: Write everything viewers hear or see in simple English.\nEnd",
  );
  // A run's pinned language overrides the configured one.
  assert.match(prompt("a", { language: "hinglish" }), /Language: Write everything viewers hear or see in Hinglish: .*Roman script only/);
});

test("a missing prompt file is named", (t) => {
  assert.throws(() => loader(t, {})("nope"), /Prompt file missing: .*nope\.md/);
});
