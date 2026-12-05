import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { archiveDir, archiveEpisode } from "../src/lib/archive.ts";

test("archive writes masters and metadata into <root>/<year>/<eNN>-<slug>/, safely twice", (t) => {
  const base = mkdtempSync(join(tmpdir(), "shorts-archive-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const mp4 = join(base, "e03-jwt-trap.mp4");
  const cover = join(base, "e03-cover.jpg");
  writeFileSync(mp4, "video");
  writeFileSync(cover, "jpg");
  const input = { root: "./archive", episode: "e03", slug: "jwt-trap", year: 2026, mp4, cover, script: { lines: ["a"] }, meta: { title: "T" }, factcheck: { pass: true } };
  const dir = archiveEpisode(input, base);
  assert.equal(dir, join(base, "archive", "2026", "e03-jwt-trap"));
  assert.deepEqual(readdirSync(dir).sort(), ["e03-cover.jpg", "e03-jwt-trap.mp4", "factcheck.json", "meta.json", "script.json", "stats.json"]);
  writeFileSync(join(dir, "stats.json"), '{"day3":100}');
  archiveEpisode({ ...input, meta: { title: "T2" } }, base);
  assert.equal(readFileSync(join(dir, "stats.json"), "utf8"), '{"day3":100}'); // stats kept
  assert.equal(JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")).title, "T2");
  const absolute = process.platform === "win32" ? "D:/Drive/Shorts" : "/mnt/drive/shorts"; // an absolute root is used as is
  assert.equal(archiveDir(absolute, 2027, "e01", "x-y", base), join(absolute, "2027", "e01-x-y"));
  assert.throws(() => archiveEpisode({ ...input, mp4: join(base, "missing.mp4") }, base), /video to archive is missing/);
  assert.equal(existsSync(join(base, "archive", "2026", "e03-jwt-trap", "e03-jwt-trap.mp4")), true);
});
