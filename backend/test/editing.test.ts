// E31 (issue #15): the pro editing engine's presets, edit decisions (pacing), camera zoom and settings.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CAPTION_STYLES, EDIT_STYLE_IDS, EDIT_STYLES, captionStyleOf, editStyleOf, hasDevanagari } from "../src/lib/editing.ts";
import { applySettings, runEditing, settingsInputSchema } from "../src/lib/settings.ts";
import { TWIST_DELAY, bezier, editDecisions, interruptGaps, isEmphasis, twistLineOf, zoomAt } from "../video/src/pacing.ts";
import { evenTiming } from "../video/src/sample.ts";

const LINES = [
  "You've shipped this bug a hundred times and nobody told you why it keeps coming back.",
  "Picture a checkout button on a slow network with a user who taps twice because nothing happened at all.",
  "Two requests leave the phone and the server happily charges the card two separate times.",
];
const TIMING = evenTiming(LINES, 0.36, 0.3);
const starts = new Set(TIMING.words.map((w) => w.start.toFixed(3)));

test("every preset is complete and sane; classic is the engine off", () => {
  for (const id of EDIT_STYLE_IDS) {
    const s = EDIT_STYLES[id];
    assert.equal(s.id, id);
    assert.ok(CAPTION_STYLES[s.captions], `${id}: caption style`);
    if (!s.pro) continue;
    const [lo, hi] = s.pacing.interrupt;
    assert.ok(lo >= 1.5 && hi <= 4 && lo <= hi, `${id}: an interrupt every 1.5–4 s`);
    assert.ok(s.punch.scale > 1 && s.punch.scale <= 1.12, `${id}: a punch-in of up to 112%`);
    assert.ok(s.punch.frames >= 4 && s.punch.frames <= 16, `${id}: eased over 4–16 frames`);
    assert.ok(s.pacing.rhythm.some((r) => r !== 1), `${id}: a varied rhythm, never a metronome`);
  }
  assert.equal(EDIT_STYLES.classic.pro, false);
  assert.equal(editStyleOf(undefined).id, "classic", "videos made before E31 stay classic");
  assert.equal(editStyleOf("nope").id, "classic");
  assert.equal(captionStyleOf(EDIT_STYLES.energetic, undefined).id, "outline");
  assert.equal(captionStyleOf(EDIT_STYLES.energetic, "box").id, "box");
});

test("classic makes no edit decisions and never zooms", () => {
  const d = editDecisions(TIMING, EDIT_STYLES.classic);
  assert.deepEqual(d.beats, []);
  assert.equal(zoomAt(d, EDIT_STYLES.classic, [0.16, 1, 0.3, 1], 0, 30), 1);
});

test("beats: a cut at every line start, interrupts on word starts (never mid-word), 2–4 s apart, varied", () => {
  for (const id of ["clean", "energetic", "cinematic", "storytelling"] as const) {
    const style = EDIT_STYLES[id];
    const d = editDecisions(TIMING, style);
    const cuts = d.beats.filter((b) => b.cut);
    assert.equal(cuts.length, LINES.length, `${id}: one cut per line`);
    assert.equal(cuts[0]?.t, 0, `${id}: the first scene starts at frame 0`);
    for (const b of d.beats.filter((x) => !x.cut)) assert.ok(starts.has(b.t.toFixed(3)), `${id}: beat at ${b.t} is a word start`);
    const gaps = interruptGaps(d);
    assert.ok(gaps.every((g) => g > 0), `${id}: in time order`);
    assert.ok(gaps.every((g) => g <= 4.6), `${id}: no stretch longer than ~4 s without an interrupt (${gaps.join(", ")})`);
    // Within a line, interrupts are at least minGap apart.
    const inner = d.beats.filter((b, i) => !b.cut && !d.beats[i - 1]?.cut).map((b, i, a) => (i ? b.t - (a[i - 1]?.t ?? 0) : Infinity));
    assert.ok(inner.every((g) => g >= style.pacing.minGap - 1e-6), `${id}: at least minGap apart`);
    assert.ok(new Set(gaps.map((g) => g.toFixed(1))).size > 1, `${id}: varied rhythm`);
  }
});

test("beats alternate punch-in and punch-out inside a line; a cut resets to 100%", () => {
  const d = editDecisions(TIMING, EDIT_STYLES.energetic);
  let expectIn = true;
  for (const b of d.beats) {
    if (b.cut) {
      assert.equal(b.scale, 1);
      expectIn = true;
      continue;
    }
    assert.equal(b.scale, expectIn ? EDIT_STYLES.energetic.punch.scale : 1);
    expectIn = !expectIn;
  }
});

test("no beat in a line's last 0.6 s, so a zoom never starts just before a cut", () => {
  const d = editDecisions(TIMING, EDIT_STYLES.energetic);
  for (const b of d.beats.filter((x) => !x.cut)) {
    const next = TIMING.lines.find((l) => l.s > b.t)?.s ?? TIMING.duration;
    assert.ok(next - b.t >= 0.6, `${b.t} is ${next - b.t} s before the cut`);
  }
});

test("hook-first: frame 0 is punched in and settles to the scene's zoom within the hook's frames", () => {
  const style = EDIT_STYLES.energetic;
  const d = editDecisions(TIMING, style);
  const ease = [0.16, 1, 0.3, 1] as const;
  const at0 = zoomAt(d, style, ease, 0, 30);
  assert.ok(Math.abs(at0 - style.hook.scale) < 1e-6, `starts at ${style.hook.scale} (${at0})`);
  const settled = zoomAt(d, style, ease, style.hook.frames / 30, 30);
  assert.ok(Math.abs(settled - 1) < 1e-6, `back to 100% after the hook (${settled})`);
});

test("a punch-in eases (never jumps) and Ken Burns keeps a held frame moving", () => {
  const style = EDIT_STYLES.clean;
  const d = editDecisions(TIMING, style);
  const beat = d.beats.find((b) => !b.cut && b.scale > 1);
  assert.ok(beat, "a punch-in exists");
  const ease = [0.16, 1, 0.3, 1] as const;
  const z = (f: number) => zoomAt(d, style, ease, beat.t + f / 30, 30);
  assert.ok(z(0) < z(2) && z(2) < z(style.punch.frames), "eases in over the punch frames");
  assert.ok(Math.abs(z(style.punch.frames) - style.punch.scale) < 1e-6);
  const span = { s: 0, e: 4 };
  const noBeats = { style: style.id, beats: [{ t: 0, scale: 1, cut: true }] };
  assert.ok(zoomAt(noBeats, style, ease, 3, 30, span) > zoomAt(noBeats, style, ease, 1, 30, span), "slow zoom across the scene");
});

test("bezier: ends fixed, monotonic for the presets", () => {
  const e = [0.65, 0, 0.35, 1] as const;
  assert.equal(bezier(e, 0), 0);
  assert.equal(bezier(e, 1), 1);
  let prev = 0;
  for (let p = 0.05; p < 1; p += 0.05) {
    const v = bezier(e, p);
    assert.ok(v >= prev);
    prev = v;
  }
  assert.ok(Math.abs(bezier(e, 0.5) - 0.5) < 0.01, "ease-in-out is symmetric");
});

test("caption emphasis: numbers, ALL-CAPS and the cue word; Devanagari is detected", () => {
  assert.ok(isEmphasis("100"));
  assert.ok(isEmphasis("₹500,"));
  assert.ok(isEmphasis("API."));
  assert.ok(isEmphasis("Retries", "retries"));
  assert.ok(!isEmphasis("the"));
  assert.ok(!isEmphasis("I"), "a one-letter capital is not shouting");
  assert.ok(!isEmphasis("a", "a"), "too short to be a cue");
  assert.ok(hasDevanagari("नमस्ते दोस्तों"));
  assert.ok(!hasDevanagari("Namaste dosto"));
});

test("runEditing: pinned on the run, else the settings; the flag off means classic", () => {
  const cfg = { video: { editStyle: "energetic", captionStyle: null } } as never;
  assert.deepEqual(runEditing({}, cfg, true), { editing: "energetic", captions: null });
  assert.deepEqual(runEditing({ editing: { editing: "cinematic", captions: "box" } }, cfg, true), { editing: "cinematic", captions: "box" });
  assert.deepEqual(runEditing({ editing: { editing: "cinematic", captions: "bad" } }, cfg, true), { editing: "cinematic", captions: null });
  assert.deepEqual(runEditing({ editing: { editing: "cinematic" } }, cfg, false), { editing: "classic", captions: null });
});

test("settings: editStyle and captionStyle are validated and applied (null clears the caption style)", () => {
  assert.equal(settingsInputSchema.safeParse({ editStyle: "wild" }).success, false);
  assert.equal(settingsInputSchema.safeParse({ captionStyle: "comic" }).success, false);
  const raw: Record<string, unknown> = { video: { layout: "reel" } };
  applySettings(raw, settingsInputSchema.parse({ editStyle: "storytelling", captionStyle: "outline" }));
  assert.deepEqual(raw.video, { layout: "reel", editStyle: "storytelling", captionStyle: "outline" });
  applySettings(raw, settingsInputSchema.parse({ captionStyle: null }));
  assert.equal((raw.video as { captionStyle: unknown }).captionStyle, null);
});

test("S41.7: the twist line gets a pattern interrupt just after its cut (pro styles only)", () => {
  const lines = TIMING.lines.length;
  const twist = twistLineOf(lines);
  const at = TIMING.lines[twist]!.s;
  const d = editDecisions(TIMING, EDIT_STYLES.energetic);
  const word = TIMING.words.find((x) => x.line === twist && x.shown !== "" && x.start >= at + TWIST_DELAY);
  assert.ok(word, "the test timing has a word after the delay");
  assert.ok(d.beats.some((b) => !b.cut && Math.abs(b.t - word.start) < 0.01), "a beat on the first word after the twist line's cut delay");
  assert.equal(editDecisions(TIMING, EDIT_STYLES.classic).beats.length, 0, "classic has no beats at all");
});
