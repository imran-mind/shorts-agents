// S41.7 (E41, issue #94): the virality score: pacing and the hook measured from the voice timing, the AI's four
// parts, 1–3 fixes, and a failed AI call never failing the video.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { scoreVirality } from "../src/agents/virality.ts";
import { createStore, ROOT } from "../src/lib/store.ts";
import { measuredFixes, mergeFixes, paceOf, totalOf } from "../src/lib/virality.ts";

test("paceOf: a visual change every 3 s with no pauses scores full pacing", () => {
  const p = paceOf({ lines: [{ s: 0, e: 2.8 }, { s: 3, e: 5.8 }, { s: 6, e: 8.8 }, { s: 9, e: 11.8 }], duration: 12 });
  assert.equal(p.score, 20);
  assert.equal(p.inBand, 4);
  assert.equal(p.deadAir, 0);
  assert.equal(p.hookOnTime, true);
});

test("paceOf: a pause over 0.4 s between lines costs 2 points; a hold over 4 s is named", () => {
  const pause = paceOf({ lines: [{ s: 0, e: 2.8 }, { s: 3.5, e: 5.9 }, { s: 6, e: 7.9 }, { s: 8, e: 10 }], duration: 10 });
  assert.equal(pause.deadAir, 1);
  assert.equal(pause.score, Math.round((4 / 4) * 20) - 2);
  const hold = paceOf({ lines: [{ s: 0, e: 2 }, { s: 6, e: 8 }], duration: 10 });
  assert.equal(hold.longestHold.line, 1);
  assert.equal(hold.longestHold.seconds, 6);
  assert.match(measuredFixes(hold).join(" "), /Line 1 holds for 6 s/);
});

test("paceOf: a late first word is a measured fix; empty timing scores 0", () => {
  const late = paceOf({ lines: [{ s: 1.6, e: 3 }, { s: 4, e: 6 }], duration: 6 });
  assert.equal(late.hookOnTime, false);
  assert.match(measuredFixes(late).join(" "), /first second/);
  assert.equal(paceOf({ lines: [], duration: 0 }).score, 0);
});

test("mergeFixes: measured first, no repeats, at most three; totalOf adds the five parts", () => {
  assert.deepEqual(mergeFixes(["A", "b"], ["b", "C", "D", "E"]), ["A", "b", "C"]);
  assert.equal(totalOf({ hook: 15, pacing: 20, clarity: 12, emotion: 10, shareability: 8 }), 65);
});

test("scoreVirality: saves the score on the run with its fixes; a missing timing is a note, not a score", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-virality-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  const store = createStore(root);
  const videoDir = join(root, "video");
  mkdirSync(join(videoDir, "src", "timing"), { recursive: true });
  writeFileSync(join(videoDir, "src", "timing", "e01.json"), JSON.stringify({ words: [], lines: [{ s: 0, e: 2.8 }, { s: 6, e: 8 }], duration: 9 }));
  const run = { episode: "e01", script: { title: "A test", lines: ["One.", "Two."] }, notes: [] as string[], costs: 0, note(m: string) { this.notes.push(m); }, addCost() { this.costs++; } };
  const ask = async () => ({ data: { hook: 16, clarity: 12, emotion: 9, shareability: 7, fixes: ["Name the number in line 2."] }, usage: { usd: 0.001, ms: 5 } }) as never;
  const v = await scoreVirality(run as never, { store, ask, videoDir });
  assert.ok(v);
  assert.equal(v.total, 16 + v.pacing + 12 + 9 + 7);
  assert.match(v.fixes.join(" "), /Line 1 holds for 6 s/);
  assert.equal(v.fixes.at(-1), "Name the number in line 2.");
  assert.equal(run.costs, 1);

  const none = { ...run, notes: [] as string[], note(m: string) { this.notes.push(m); } };
  assert.equal(await scoreVirality(none as never, { store, ask, videoDir: join(root, "nothing") }), null);
  assert.match(none.notes.join(" "), /no voice timing yet/);
});
