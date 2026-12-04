// The backlog index (backlog.md) stays in step with the epic files (backlog/E<nn>-*.md).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "../src/lib/store.ts";

const REPO = join(ROOT, ".."); // backlog.md and backlog/ sit at the repository root
const DIR = join(REPO, "backlog");
const read = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const epicFiles = () => readdirSync(DIR).filter((f) => /^E\d{2}-[a-z0-9-]+\.md$/.test(f)).sort();

/** Stories of one epic file: id and whether its status is done. */
function stories(file: string): { id: string; done: boolean }[] {
  return [...read(join(DIR, file)).matchAll(/^### (S[\w.]+)[^\n]*\nStatus: ([^\n]*)/gm)].map((m) => ({ id: m[1]!, done: m[2]!.trim().startsWith("done") }));
}

/** Rows of the index's epic table: link target and the Done column. */
function rows(): { file: string; done: string }[] {
  return [...read(join(REPO, "backlog.md")).matchAll(/^\| \[[^\]]*(?:\[Owner\])?\]\(backlog\/([^)]+)\) \|.*\| ([^|]+) \|$/gm)].map((m) => ({ file: m[1]!, done: m[2]!.trim() }));
}

test("backlog: every epic file is in the index once, and every index link exists", () => {
  const listed = rows().map((r) => r.file);
  assert.deepEqual([...listed].sort(), epicFiles());
  assert.equal(new Set(listed).size, listed.length);
  for (const f of listed) assert.ok(existsSync(join(DIR, f)), f);
});

test("backlog: the Done column matches the stories in each epic file", () => {
  for (const r of rows()) {
    const s = stories(r.file);
    assert.ok(s.length > 0, `${r.file} has no stories`);
    assert.equal(r.done, `${s.filter((x) => x.done).length}/${s.length}`, `${r.file}: update the Done column in backlog.md`);
  }
});

test("backlog: story ids are unique and belong to their epic's file", () => {
  const seen = new Set<string>();
  for (const f of epicFiles()) {
    const n = Number(f.slice(1, 3));
    for (const { id } of stories(f)) {
      assert.ok(!seen.has(id), `${id} appears twice`);
      seen.add(id);
      assert.match(id, new RegExp(`^S${n}\\.`), `${id} is in ${f}`);
    }
  }
});
