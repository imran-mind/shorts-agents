import assert from "node:assert/strict";
import { test } from "node:test";
import type { ask } from "../src/lib/llm.ts";
import type { Storyboard } from "../src/lib/scenes.ts";
import { cfg } from "../src/lib/store.ts";
import { checkStoryboard, fullPrompt, imageSpans, promptProblem, tidyBoard, tidyPrompt, writeStoryboard } from "../src/lib/storyboard.ts";
import { VISUAL_STYLE_IDS, VISUAL_STYLE_PROMPTS } from "../src/lib/looks.ts";

const PLACES = ["harbour", "archive", "desert", "forest", "tower", "tunnel", "bridge", "market", "library", "glacier", "rooftop", "garden"];
const board = (n = 12): Storyboard => ({
  mood: "curious",
  visualAnchor: "A small silver robot explores a vast blue archive.",
  scenes: PLACES.slice(0, n).map((p, i) => ({ scene: i + 1, imagePrompt: `The robot crosses a ${p} at dusk, wide shot.` })),
});
const LINES = Array.from({ length: 12 }, (_, i) => `Line ${i} about the [A P I|API].`);

test("imageSpans: one image per line up to 12; more lines share, every line covered once, in order", () => {
  assert.deepEqual(imageSpans(3), [{ from: 0, to: 0 }, { from: 1, to: 1 }, { from: 2, to: 2 }]);
  for (const n of [1, 11, 12, 13, 16, 19, 48]) {
    const spans = imageSpans(n);
    assert.equal(spans.length, Math.min(12, n));
    assert.deepEqual(spans.flatMap((s) => Array.from({ length: s.to - s.from + 1 }, (_, k) => s.from + k)), Array.from({ length: n }, (_, i) => i));
  }
});

test("image prompts never ask for writing, digits, quotes or Hindi", () => {
  assert.equal(promptProblem("A glowing neural network above a desk, close-up"), null);
  assert.equal(promptProblem("A letterbox on a contextual street"), null); // whole words only
  for (const bad of ["", "A sign saying hello", "Bold text on a wall", "A company logo", "a speech bubble", 'A door marked "exit"', "12 servers in a row", "एक रोबोट"]) assert.ok(promptProblem(bad), bad);
});

test("checkStoryboard: the count, the shared world and repeats", () => {
  assert.deepEqual(checkStoryboard(board(), 12), []);
  assert.match(checkStoryboard(board(11), 12)[0] ?? "", /11 scenes; there must be exactly 12/);
  const repeated = board();
  repeated.scenes[4] = { ...repeated.scenes[1]! };
  assert.deepEqual(checkStoryboard(repeated, 12), ["scene 5 repeats scene 2: every scene needs its own picture"]);
  assert.match(checkStoryboard({ ...board(), visualAnchor: "A world with a logo" }, 12)[0] ?? "", /^visualAnchor mentions "logo"/);
});

test("fullPrompt: the scene, the shared world, then the look once", () => {
  for (const style of VISUAL_STYLE_IDS) {
    const p = fullPrompt("A robot waves. ", "A blue archive.", style);
    assert.equal(p, `A robot waves. Consistent world: A blue archive. ${VISUAL_STYLE_PROMPTS[style]}`);
    assert.ok(p.endsWith("no text, no watermark"));
  }
});

test("writeStoryboard: the prompt has the shown lines and the look; a broken board is retried with what to fix", async () => {
  const prompts: string[] = [];
  const answers = [{ ...board(), scenes: [{ scene: 1, imagePrompt: "Bold text" }, ...board().scenes.slice(1)] }, board()];
  const fake = (async (p: string, schema: { parse(v: unknown): unknown }) => (prompts.push(p), { data: schema.parse(answers.shift()), usage: { usd: 0.01, ms: 5 } })) as unknown as typeof ask;
  let usd = 0;
  const got = await writeStoryboard({ title: "T", lines: LINES, style: "anime" }, { cfg, ask: fake, onCost: (u) => (usd += u) });
  assert.equal(got.scenes.length, 12);
  assert.equal(usd, 0.02);
  assert.match(prompts[0]!, /^1: Line 0 about the API\.$/m);
  assert.ok(prompts[0]!.includes(tidyPrompt(VISUAL_STYLE_PROMPTS.anime)));
  assert.match(prompts[1]!, /scene 1: the image prompt mentions "text"/);
  const always = (async () => ({ data: board(3), usage: { usd: 0, ms: 0 } })) as unknown as typeof ask;
  await assert.rejects(writeStoryboard({ title: "T", lines: LINES, style: "anime" }, { cfg, ask: always, onCost: () => {} }), /still breaks the rules after 3 tries/);
});

test("boilerplate copied from the look is dropped, not sent back for a rewrite; real problems stay", () => {
  assert.equal(tidyPrompt("A robot in a vast hall, cyan light, 8k, no text, no watermark"), "A robot in a vast hall, cyan light");
  assert.equal(tidyPrompt("A robot, ultra-detailed, 8K, lit from behind. No text or logos."), "A robot, lit from behind.");
  assert.equal(tidyPrompt("9:16 vertical composition, a silver key on sand"), "a silver key on sand");
  for (const style of VISUAL_STYLE_IDS) assert.doesNotMatch(tidyPrompt(VISUAL_STYLE_PROMPTS[style]), /\d+k|no text|watermark/i);
  assert.match(promptProblem(tidyPrompt("A sign with 300 pages, 8k")) ?? "", /digits/);
  assert.match(promptProblem(tidyPrompt("A wall of text glowing")) ?? "", /mentions/);
});

test("tidyBoard: scenes by number; an invented extra is dropped, a missing one still fails the check", () => {
  const extra = { ...board(), scenes: [{ scene: 13, imagePrompt: "One too many" }, ...board().scenes] };
  assert.deepEqual(tidyBoard(extra, 12), board());
  assert.match(checkStoryboard(tidyBoard({ ...board(), scenes: board().scenes.slice(1) }, 12), 12)[0] ?? "", /11 scenes/);
});
