import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanup, cleanupDue, DAY, plan, protectedPath, type CleanupRoots } from "../src/lib/cleanup.ts";

const NOW = Date.parse("2026-12-20T00:00:00Z");

function tree(t: { after(fn: () => void): void }) {
  const base = mkdtempSync(join(tmpdir(), "shorts-clean-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const roots: CleanupRoots = {
    videoOut: join(base, "video", "out"),
    voice: join(base, "video", "public", "voice"),
    images: join(base, "video", "public", "images"),
    research: join(base, "data", "research"),
    tmp: join(base, "tmp"),
    archive: join(base, "archive"),
    data: join(base, "data"),
  };
  const put = (path: string, daysOld: number, dir = false) => {
    mkdirSync(dir ? path : join(path, ".."), { recursive: true });
    if (!dir) writeFileSync(path, "x".repeat(100));
    const t = (NOW - daysOld * DAY) / 1000;
    utimesSync(path, t, t);
    return path;
  };
  return { roots, put };
}

test("deletes what can be made again, keeps the rest", (t) => {
  const { roots, put } = tree(t);
  const keep = [
    put(join(roots.videoOut, "e05-x.mp4"), 90), // a render: kept (archive has the master, but cleanup isn't told to remove MP4s)
    put(join(roots.videoOut, "review", "e06.jpg"), 13), // sheet newer than 14 days
    put(join(roots.research, "s1.png"), 29),
    put(join(roots.voice, "e06.wav"), 90), // not archived
    put(join(roots.images!, "e06-01.webp"), 90),
    put(join(roots.tmp, "remotion-fresh"), 0, true),
    put(join(roots.tmp, "someone-elses-folder"), 90, true),
    put(join(roots.archive, "2026", "e05-x", "e05.jpg"), 90),
    put(join(roots.data, "posted.json"), 90),
  ];
  const gone = [
    put(join(roots.videoOut, "e07.mp4.part"), 0),
    put(join(roots.videoOut, "review", "e05.jpg"), 15),
    put(join(roots.research, "old", "s0.png"), 31),
    put(join(roots.voice, "e05.wav"), 1),
    put(join(roots.images!, "e05-01.webp"), 1),
    put(join(roots.images!, "e05-03-2.png"), 1),
    put(join(roots.tmp, "remotion-webpack-bundle-abc"), 2, true),
  ];
  const dry = cleanup(roots, new Set(["e05"]), NOW, true);
  assert.equal(dry.lines.length, 7);
  assert.ok(gone.every((g) => existsSync(g)), "dry run deletes nothing");

  const res = cleanup(roots, new Set(["e05"]), NOW);
  assert.equal(res.lines.length, 7);
  assert.ok(res.lines.some((l) => /voice of e05, which is archived/.test(l)));
  assert.equal(res.bytes, 600); // six files of 100 bytes; the folder counts 0
  for (const g of gone) assert.equal(existsSync(g), false, g);
  for (const k of keep) assert.equal(existsSync(k), true, k);
});

test("S41.4: cached voice lines go after 30 days unused", () => {
  const f = (path: string, days: number) => ({ path, mtimeMs: NOW - days * 86_400_000, dir: false });
  const files = { out: [], review: [], research: [], tmp: [], voice: [], voiceCache: [f("/v/tts/.cache/a.wav", 31), f("/v/tts/.cache/a.json", 31), f("/v/tts/.cache/b.wav", 5)] };
  const planned = plan(files, new Set(), NOW, { archive: "/p/archive", data: "/p/data" });
  assert.deepEqual(planned.map((x) => x.path), ["/v/tts/.cache/a.wav", "/v/tts/.cache/a.json"]);
});

test("archive/ and data/*.json are never planned, whatever the input", () => {
  const roots = { archive: "/p/archive", data: "/p/data" };
  assert.equal(protectedPath("/p/archive/2026/e01/e01.wav", roots), true);
  assert.equal(protectedPath("/p/data/runs/2026-12-01.json", roots), true);
  assert.equal(protectedPath("/p/data/research/a.png", roots), false);
  const files = { out: [], review: [], research: [], tmp: [], voice: [{ path: "/p/archive/e01.wav", mtimeMs: 0, dir: false }] };
  assert.deepEqual(plan(files, new Set(["e01"]), NOW, roots), []);
});

test("weekly", () => {
  assert.equal(cleanupDue(undefined, NOW), true);
  assert.equal(cleanupDue(new Date(NOW - 6 * DAY).toISOString(), NOW), false);
  assert.equal(cleanupDue(new Date(NOW - 7 * DAY).toISOString(), NOW), true);
});
