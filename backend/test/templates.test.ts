// E23 (issue #23): video templates by channel category: the file, the snapshot, the precedence and the prompt.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  controlsOf,
  fitWarnings,
  findTemplate,
  loadTemplates,
  moodOf,
  snapshotFor,
  snapshotOf,
  styleOf,
  templateProblem,
  templateProblems,
  templateRules,
  templates,
  templatesFor,
  templatesList,
  type TemplatesFile,
} from "../src/lib/templates.ts";
import { parseRunArgs } from "../src/lib/args.ts";
import { applySettings, settingsInputSchema } from "../src/lib/settings.ts";
import { run as styleRun } from "../src/agents/style.ts";

const f = templates();

test("templates.yml: valid, 25 categories, 2–3 universal templates, 4+ templates in each launch category", () => {
  assert.equal(f.categories.length, 25);
  const universal = f.templates.filter((t) => t.universal);
  assert.ok(universal.length >= 2 && universal.length <= 3);
  for (const c of ["education", "tech", "finance", "facts", "horror", "motivation"]) {
    const own = templatesFor(c, f).filter((t) => !t.universal);
    assert.ok(own.length >= 4 && own.length <= 8, `${c}: ${own.length}`);
  }
  // Every category gets at least the universal ones.
  assert.ok(templatesFor("gaming", f).length >= 2);
  assert.equal(f.default, "classic-explainer");
  for (const c of f.categories) assert.ok(c.hi && c.icon && c.description, c.id); // English + Hindi labels
});

test("templateProblems: duplicates, unknown categories, a style the engine can't render, a bad default", () => {
  const bad: TemplatesFile = structuredClone(f);
  bad.templates.push({ ...structuredClone(bad.templates[0]!), universal: false, categories: ["nope"] });
  bad.templates.push({ ...structuredClone(bad.templates[1]!), id: "anime-x", visual: { style: "anime" }, renders: true });
  bad.default = "dark-cinematic-narration";
  const out = templateProblems(bad);
  assert.ok(out.some((l) => /classic-explainer is listed twice/.test(l)));
  assert.ok(out.some((l) => /no category nope/.test(l)));
  assert.ok(out.some((l) => /can't render "anime"/.test(l)));
  assert.ok(out.some((l) => /default: dark-cinematic-narration must be universal/.test(l)));
});

test("loadTemplates: a broken file stops with a clear message", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "tpl-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "t.yml"), "version: 1\ndefault: x\ncategories: []\ntemplates: []\n");
  assert.throws(() => loadTemplates(join(dir, "t.yml")), /templates.yml\) is invalid/);
  assert.throws(() => loadTemplates(join(dir, "missing.yml")), /Templates file missing/);
});

test("templatesFor: the category's own templates by order, then the universal ones; coming soon included but not pickable", () => {
  const list = templatesFor("horror", f);
  assert.equal(list[0]!.id, "dark-cinematic-narration");
  assert.deepEqual(list.slice(-3).map((t) => t.universal), [true, true, true]);
  assert.equal(templateProblem("anime-horror", f), "Anime Horror Tale is coming soon: pick another template");
  assert.equal(templateProblem("nope", f), "There is no template nope");
  assert.equal(templateProblem("dark-cinematic-narration", f), null);
});

test("snapshotFor: this video's choice > the user's default > the platform default; a copy, not a reference", () => {
  const saved = { category: "horror", id: "dark-cinematic-narration" };
  assert.deepEqual(pick(snapshotFor({ video: "fast-facts-countdown", saved }, f)), ["fast-facts-countdown", "video", "horror"]);
  assert.deepEqual(pick(snapshotFor({ saved }, f)), ["dark-cinematic-narration", "default", "horror"]);
  assert.deepEqual(pick(snapshotFor({ saved: { category: null, id: null } }, f)), ["classic-explainer", "platform", null]);
  // A coming-soon template is never used: the default is.
  assert.deepEqual(pick(snapshotFor({ video: "anime-horror", saved }, f)), ["dark-cinematic-narration", "default", "horror"]);
  const snap = snapshotFor({ saved }, f);
  assert.equal(snap.version, 1);
  findTemplate("dark-cinematic-narration", f)!.script.tone = "playful"; // the file changes later …
  assert.equal(snap.config.script.tone, "dramatic"); // … the video keeps its own
  findTemplate("dark-cinematic-narration", f)!.script.tone = "dramatic";
});
const pick = (s: ReturnType<typeof snapshotFor>) => [s.id, s.from, s.category];

test("a snapshot drives the scene style, the music mood and the script prompt; no snapshot = as before", () => {
  const horror = snapshotFor({ video: "dark-cinematic-narration" }, f);
  assert.equal(styleOf(horror), "chapters");
  assert.equal(moodOf(horror), "tense");
  const rules = templateRules(horror);
  assert.match(rules, /Template: Dark Cinematic Narration/);
  assert.match(rules, /Tone: dramatic/);
  assert.match(rules, /sensory details/);
  const classic = snapshotFor({}, f);
  assert.equal(styleOf(classic), undefined); // rotate: the usual rotation
  assert.equal(moodOf(classic), undefined);
  assert.equal(snapshotOf({}), undefined);
  assert.equal(templateRules(undefined), "(none: use the channel's usual style)");
  // Three templates, three clearly different styles.
  const three = ["dark-cinematic-narration", "fast-facts-countdown", "step-by-step-explainer"].map((id) => snapshotFor({ video: id }, f));
  assert.equal(new Set(three.map(styleOf)).size, 3);
  assert.equal(new Set(three.map(templateRules)).size, 3);
});

test("style step: a template's style wins over the rotation", async () => {
  const notes: string[] = [];
  const state = { template: snapshotFor({ video: "fast-facts-countdown" }, f), note: (l: string) => notes.push(l) } as never as Parameters<typeof styleRun>[0];
  const store = { cfg: () => ({ styles: [{ name: "box-world" }, { name: "neon" }] }), posted: { get: () => [] } } as never;
  await styleRun(state, { store });
  assert.equal((state as { style?: string }).style, "neon");
  assert.match(notes[0]!, /template Fast Facts Countdown/);
});

test("fitWarnings: a layout or language the template wasn't made for warns; it still renders", () => {
  const reelOnly = findTemplate("quick-lesson", f)!;
  assert.deepEqual(fitWarnings(reelOnly, "reel", "english"), []);
  assert.match(fitWarnings(reelOnly, "desktop", "english")[0]!, /Made for 9:16/);
  assert.match(fitWarnings({ layouts: ["reel"], languages: ["english"] }, "reel", "hinglish")[0]!, /Hinglish/);
});

test("settings: category and template are checked and saved; null clears", () => {
  assert.equal(settingsInputSchema.safeParse({ category: "horror", template: "dark-cinematic-narration" }).success, true);
  assert.equal(settingsInputSchema.safeParse({ category: "nope" }).success, false);
  assert.equal(settingsInputSchema.safeParse({ template: "anime-horror" }).success, false); // coming soon
  assert.equal(settingsInputSchema.safeParse({ template: null }).success, true);
  const raw: Record<string, unknown> = {};
  applySettings(raw, { category: "horror", template: "dark-cinematic-narration" });
  assert.deepEqual(raw.template, { category: "horror", id: "dark-cinematic-narration" });
  applySettings(raw, { template: null });
  assert.deepEqual(raw.template, { category: "horror", id: null });
});

test("templatesList: what the gallery shows, the saved choice checked; run --template", () => {
  const l = templatesList({ category: "horror", id: "dark-cinematic-narration" }, f);
  assert.equal(l.categories.find((c) => c.id === "horror")!.own, 5); // E43: + AI Faceless Story
  assert.deepEqual(l.selected, { category: "horror", template: "dark-cinematic-narration" });
  assert.deepEqual(templatesList({ category: "gone", id: "anime-horror" }, f).selected, { category: null, template: null });
  const t = l.templates.find((x) => x.id === "dark-cinematic-narration")!;
  assert.ok(t.controls.some((c) => /Music: tense/.test(c)));
  assert.ok(controlsOf(findTemplate("classic-explainer", f)!).some((c) => /rotating/.test(c)));
  assert.deepEqual(parseRunArgs(["--new", "--template", "fast-facts-countdown"]), { fresh: true, template: "fast-facts-countdown" });
  assert.throws(() => parseRunArgs(["--template", "../x"]), /--template <id>/);
});
