import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pickTrack, tracksFor } from "../src/lib/music.ts";
import { MUSIC, musicVolume } from "../video/src/timeline.ts";

test("tracksFor lists audio files of a mood folder", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "shorts-music-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "public", "music", "tense"), { recursive: true });
  for (const f of ["b.mp3", "a.wav", "notes.txt"]) writeFileSync(join(dir, "public", "music", "tense", f), "");
  assert.deepEqual(tracksFor(dir, "tense"), ["tense/a.wav", "tense/b.mp3"]);
  assert.deepEqual(tracksFor(dir, "calm"), []);
});

test("pickTrack avoids the last 3 used; falls back to the one used longest ago; null without tracks", () => {
  const tracks = ["t/1", "t/2", "t/3", "t/4"];
  assert.equal(pickTrack(tracks, ["t/4", "t/1", "t/2", "t/3"], () => 0.9), "t/4"); // only t/4 is fresh
  assert.equal(pickTrack(["t/1", "t/2"], ["t/2", "t/1"]), "t/2");
  assert.equal(pickTrack([], []), null);
});

test("music ducks under the voice and fades in and out", () => {
  const timing = { words: [], lines: [{ s: 1, e: 3 }, { s: 4, e: 6 }], duration: 6 };
  assert.equal(musicVolume(timing, 0, 7), 0);
  assert.equal(musicVolume(timing, 2, 7), MUSIC.under);
  assert.equal(musicVolume(timing, 3.5, 7), MUSIC.gaps);
  assert.ok(musicVolume(timing, 6.9, 7) < MUSIC.under);
});
