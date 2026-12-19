import assert from "node:assert/strict";
import { linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { cfg, createStore, readJSON, writeJSON } from "../src/lib/store.ts";

function tempRoot(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "shorts-store-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
// Local-time constructor, so the tests pass in any timezone.
const at = (day: number, h = 12, m = 0, s = 0) => () => new Date(2026, 10, day, h, m, s);

test("writeJSON replaces the file instead of writing into it", (t) => {
  const dir = tempRoot(t);
  const file = join(dir, "a.json");
  writeJSON(file, { v: 1 });
  // A hard link keeps pointing at the original file: an in-place write would change it too.
  const link = join(dir, "link.json");
  linkSync(file, link);
  writeJSON(file, { v: 2 });
  assert.deepEqual(readJSON(file), { v: 2 });
  assert.deepEqual(readJSON(link), { v: 1 });
  assert.deepEqual(readdirSync(dir).sort(), ["a.json", "link.json"]);
});

test("a failed writeJSON throws and leaves no temp file", (t) => {
  const dir = tempRoot(t);
  mkdirSync(join(dir, "taken.json", "child"), { recursive: true }); // rename onto a folder fails
  assert.throws(() => writeJSON(join(dir, "taken.json"), { v: 1 }));
  assert.deepEqual(readdirSync(dir), ["taken.json"]);
});

test("readJSON: fallback when missing, error naming the file when corrupt", (t) => {
  const dir = tempRoot(t);
  assert.deepEqual(readJSON(join(dir, "none.json"), []), []);
  writeFileSync(join(dir, "bad.json"), "{ nope");
  assert.throws(() => readJSON(join(dir, "bad.json")), /bad\.json is not valid JSON/);
});

test("cfg accepts the committed config.json and rejects a misspelled setting", (t) => {
  const good = cfg();
  assert.equal(good.publish.requireApproval, true);
  const dir = tempRoot(t);
  assert.throws(() => createStore(dir).cfg(), /config\.json is missing/);
  writeJSON(join(dir, "config.json"), { ...good, chanel: "typo" });
  assert.throws(() => createStore(dir).cfg(), /chanel/);
  // S19.6: a profile saved while comment replies existed still loads.
  writeJSON(join(dir, "config.json"), { ...good, reply: { autoPost: false, guideKeyword: "GUIDE", guideLink: "", voice: "v" } });
  assert.equal(createStore(dir).cfg().channel, good.channel);
});

test("collections: empty defaults, round trip, unknown fields kept, bad data rejected", (t) => {
  const s = createStore(tempRoot(t));
  for (const c of [s.hookBank, s.contentMap, s.lessons, s.posted, s.discoveredChannels])
    assert.deepEqual(c.get(), []);
  assert.equal(s.channelStats.get(), null);
  assert.deepEqual(s.telegramOffset.get(), { offset: 0 });

  const lesson = { lesson: "Show the object first", from: "e01", date: "2026-11-28", extra: 1 };
  s.lessons.set([lesson]);
  assert.deepEqual(s.lessons.get(), [lesson]);
  assert.throws(() => s.telegramOffset.set({ offset: -1 }), /telegram-offset\.json has invalid content/);
  assert.deepEqual(s.telegramOffset.get(), { offset: 0 });
});

test("run ids: date, then -2, -3; -10 sorts after -9; a new day starts over", (t) => {
  const root = tempRoot(t);
  const s = createStore(root, at(28));
  assert.equal(s.currentRunId(), "2026-11-28");
  assert.equal(s.newRunId(), "2026-11-28");
  for (let n = 1; n <= 10; n++) {
    const id = s.newRunId();
    assert.equal(id, n === 1 ? "2026-11-28" : `2026-11-28-${n}`);
    s.runState(id).save();
    assert.equal(s.currentRunId(), id);
  }
  assert.deepEqual(s.allRuns().slice(-2), ["2026-11-28-9", "2026-11-28-10"]);
  assert.equal(createStore(root, at(29)).currentRunId(), "2026-11-29");
});

test("run ids use the local date just after and just before midnight", (t) => {
  const root = tempRoot(t);
  assert.equal(createStore(root, at(28, 0, 5)).currentRunId(), "2026-11-28");
  assert.equal(createStore(root, at(28, 23, 55)).currentRunId(), "2026-11-28");
});

test("runState rejects ids that aren't run ids", (t) => {
  assert.throws(() => createStore(tempRoot(t)).runState("../config"), /Invalid run id/);
});

test("mark is idempotent and persisted", (t) => {
  const s = createStore(tempRoot(t), at(28));
  const run = s.runState();
  run.mark("research");
  run.mark("hooks");
  run.mark("research");
  assert.deepEqual(s.runState().done, ["research", "hooks"]);
});

test("notes are timestamped and keep their order across reloads", (t) => {
  const s = createStore(tempRoot(t), at(28, 9, 5, 7));
  s.runState().note("first");
  s.runState().note("second");
  s.runState().note("third");
  assert.deepEqual(s.runState().log, ["09:05:07 first", "09:05:07 second", "09:05:07 third"]);
});

test("addCost totals; step outputs are saved and methods are not", (t) => {
  const root = tempRoot(t);
  const s = createStore(root, at(28));
  const run = s.runState();
  run.topic = { topic: "GPS" };
  run.addCost(0.25, 1200, "hooks");
  run.addCost(0.5, 800, "script");
  assert.deepEqual(JSON.parse(readFileSync(join(root, "data", "runs", "2026-11-28.json"), "utf8")), {
    date: "2026-11-28",
    done: [],
    current: null,
    failed: null,
    log: [],
    costUsd: 0.75,
    costs: [
      { step: "hooks", usd: 0.25, ms: 1200 },
      { step: "script", usd: 0.5, ms: 800 },
    ],
    topic: { topic: "GPS" },
  });
});
