import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { autorun, due, lastAutorun, liveLock, lockFile, nextStart, type Made, type ScheduleOps } from "../src/autorun.ts";
import { addIdeas } from "../src/lib/ideas.ts";
import { createStore } from "../src/lib/store.ts";

const ALL = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const ops = (o: Partial<ScheduleOps> = {}): ScheduleOps => ({ mode: "scheduled", days: ALL, runAt: "09:15", maxPerDay: 3, ...o });
// Local times (the schedule uses this computer's clock). 2026-12-04 is a Friday.
const at = (d: string, hm: string) => new Date(`${d}T${hm}:00`);

test("due: scheduled days at or after the time, once a day; never on demand", () => {
  assert.equal(due(at("2026-12-04", "09:14"), ops(), undefined), false);
  assert.equal(due(at("2026-12-04", "09:15"), ops(), undefined), true);
  assert.equal(due(at("2026-12-04", "17:40"), ops(), "2026-12-03"), true); // asleep at 09:15: catches up
  assert.equal(due(at("2026-12-04", "17:40"), ops(), "2026-12-04"), false); // already started today
  assert.equal(due(at("2026-12-04", "10:00"), ops({ days: ["Mon", "Wed"] }), undefined), false); // Friday isn't chosen
  assert.equal(due(at("2026-12-04", "10:00"), ops({ days: ["Fri"] }), undefined), true);
  assert.equal(due(at("2026-12-04", "10:00"), ops({ mode: "on-demand" }), undefined), false);
});

test("nextStart: today if not started yet, else the next chosen day", () => {
  const show = (d: Date | null) => d && `${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  assert.equal(show(nextStart(at("2026-12-04", "08:00"), ops(), undefined)), "4 09:15");
  assert.equal(show(nextStart(at("2026-12-04", "08:00"), ops(), "2026-12-04")), "5 09:15");
  assert.equal(show(nextStart(at("2026-12-04", "08:00"), ops({ days: ["Mon"] }), undefined)), "7 09:15");
  assert.equal(show(nextStart(at("2026-12-04", "11:00"), ops(), undefined)), "4 11:00"); // overdue: the next tick
  assert.equal(nextStart(at("2026-12-04", "08:00"), ops({ mode: "on-demand" }), undefined), null);
  assert.equal(nextStart(at("2026-12-04", "08:00"), ops({ days: [] }), undefined), null);
});

function setup(t: TestContext, maxPerDay = 3) {
  const root = mkdtempSync(join(tmpdir(), "shorts-autorun-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cfg = JSON.parse(readFileSync(new URL("../config.json", import.meta.url), "utf8"));
  cfg.ops = { ...cfg.ops, maxPerDay };
  writeFileSync(join(root, "config.json"), JSON.stringify(cfg));
  const store = createStore(root);
  const lines: string[] = [];
  const topics: (string | undefined)[] = [];
  let n = 0;
  const results = new Map<string, Made>();
  const make = async (topic: string | undefined): Promise<Made> => {
    topics.push(topic);
    // While a video is made its idea shows "making".
    if (topic) assert.equal(store.ideas.get().find((i) => i.text === topic)?.status, "making");
    const runId = `2026-12-05${++n > 1 ? `-${n}` : ""}`;
    if (topic === "boom") throw new Error("Claude is down");
    return results.get(topic ?? "") ?? { runId, ok: true, episode: `e1${n}` };
  };
  const deps = { store, make, log: (l: string) => void lines.push(l), now: () => new Date("2026-12-05T03:45:00Z") };
  return { store, deps, lines, topics, results };
}

test("autorun: the day's ideas in order up to the cap; the rest move to the next day; a failure doesn't stop the others", async (t) => {
  const { store, deps, lines, topics, results } = setup(t, 3);
  store.ideas.set(addIdeas([], "2026-12-05", "REST APIs\nboom\nDocker size\nDNS\nVector DBs", new Date()).list);
  results.set("Docker size", { runId: "2026-12-05-3", ok: false, error: "factcheck failed" });

  const r = await autorun("2026-12-05", deps);
  assert.deepEqual(r, { made: 1, failed: 2 });
  assert.deepEqual(topics, ["REST APIs", "boom", "Docker size"]);
  const by = Object.fromEntries(store.ideas.get().map((i) => [i.text, i]));
  assert.deepEqual([by["REST APIs"]?.status, by["REST APIs"]?.episode, by["REST APIs"]?.runId], ["made", "e11", "2026-12-05"]);
  assert.deepEqual([by["boom"]?.status, by["boom"]?.error], ["failed", "Claude is down"]);
  assert.deepEqual([by["Docker size"]?.status, by["Docker size"]?.runId], ["failed", "2026-12-05-3"]);
  for (const moved of ["DNS", "Vector DBs"]) assert.deepEqual([by[moved]?.status, by[moved]?.date, by[moved]?.movedFrom], ["queued", "2026-12-06", "2026-12-05"]);
  assert.equal(lastAutorun(store.dataDir), "2026-12-05");
  assert.ok(lines.some((l) => /2 ideas over the limit of 3 a day moved to the next day/.test(l)));
  assert.match(lines.at(-1) ?? "", /done, 1 made, 2 failed/);
});

test("autorun: no ideas for the day, so one video on a topic the AI picks", async (t) => {
  const { store, deps, topics, lines } = setup(t);
  store.ideas.set(addIdeas([], "2026-12-06", "tomorrow's idea", new Date()).list);
  assert.deepEqual(await autorun("2026-12-05", deps), { made: 1, failed: 0 });
  assert.deepEqual(topics, [undefined]);
  assert.equal(store.ideas.get()[0]?.status, "queued"); // other days untouched
  assert.ok(lines.some((l) => /no ideas for 2026-12-05, so the AI picks a topic/.test(l)));
});

test("autorun (E24): ideas past the daily quota are skipped (not moved), with the reason and a message", async (t) => {
  const { store, deps, lines, topics } = setup(t, 3);
  const told: string[] = [];
  store.ideas.set(addIdeas([], "2026-12-05", "REST APIs\nDNS\nVector DBs", new Date()).list);
  assert.deepEqual(await autorun("2026-12-05", { ...deps, room: 1, notify: async (m) => void told.push(m) }), { made: 1, failed: 0 });
  assert.deepEqual(topics, ["REST APIs"]);
  const skipped = store.ideas.get().filter((i) => i.status === "skipped");
  assert.deepEqual(skipped.map((i) => [i.text, i.date, i.error]), [["DNS", "2026-12-05", "daily_quota_exceeded"], ["Vector DBs", "2026-12-05", "daily_quota_exceeded"]]);
  assert.deepEqual(told, ['Your scheduled video "DNS" was skipped because your daily video quota was reached.', 'Your scheduled video "Vector DBs" was skipped because your daily video quota was reached.']);
  assert.ok(lines.some((l) => /skipped "DNS": the daily video quota is used up/.test(l)));

  const none = setup(t, 3);
  none.store.ideas.set(addIdeas([], "2026-12-05", "REST APIs", new Date()).list);
  assert.deepEqual(await autorun("2026-12-05", { ...none.deps, room: 0 }), { made: 0, failed: 0 });
  assert.deepEqual(none.topics, []);
  assert.deepEqual([none.store.ideas.get()[0]?.date, none.store.ideas.get()[0]?.status], ["2026-12-05", "skipped"]); // no surprise retry tomorrow
  assert.ok(none.lines.some((l) => /the daily video quota is used up, so no video today/.test(l)));

  // No ideas and no room: no AI-picked video either, and the user is told.
  const empty = setup(t, 3);
  const said: string[] = [];
  assert.deepEqual(await autorun("2026-12-05", { ...empty.deps, room: 0, notify: async (m) => void said.push(m) }), { made: 0, failed: 0 });
  assert.deepEqual(empty.topics, []);
  assert.equal(said.length, 1);
});

test("liveLock: a lock whose process is gone is ignored", (t) => {
  const { store } = setup(t);
  assert.equal(liveLock(store.dataDir), null);
  mkdirSync(store.dataDir, { recursive: true });
  writeFileSync(lockFile(store.dataDir), JSON.stringify({ pid: 4242, date: "2026-12-05", log: "x", started: "" }));
  assert.equal(liveLock(store.dataDir, () => false), null);
  assert.equal(liveLock(store.dataDir, (pid) => pid === 4242)?.date, "2026-12-05");
  writeFileSync(lockFile(store.dataDir), "not json");
  assert.equal(liveLock(store.dataDir, () => true), null);
});
