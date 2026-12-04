import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createDashboard } from "../src/api/server.ts";
import { draftsMonth, draftsOf, makeTime, statusOf } from "../src/api/drafts.ts";
import type { RunData } from "../src/lib/schemas.ts";
import { createStore } from "../src/lib/store.ts";
import { addTiming } from "../src/pipeline.ts";

const run = (date: string, extra: Record<string, unknown> = {}): RunData => ({ date, done: [], current: null, failed: null, log: [], costUsd: 0, costs: [], ...extra }) as RunData;
const made = (date: string, ep: string, extra: Record<string, unknown> = {}) =>
  run(date, { episode: ep, render: { mp4: `/out/${ep}.mp4` }, meta: { title: `Title ${ep}`, cover: `/out/${ep}.jpg` }, video: { duration: 55.4 }, costUsd: 1.0612, ...extra });

test("drafts: only runs with an episode and an MP4, oldest first, -2 after the first run of a day", () => {
  const items = draftsOf([
    made("2026-12-04-2", "e02"),
    run("2026-12-04-3", { episode: "e03" }), // not rendered yet
    made("2026-12-04", "e01"),
    made("2026-12-10", "e10", { meta: undefined, topic: { topic: "why GPUs" } }),
    made("2026-11-30", "e00", { meta: {}, topic: undefined }),
  ]);
  assert.deepEqual(items.map((d) => d.episode), ["e00", "e01", "e02", "e10"]);
  assert.deepEqual(items.map((d) => d.title), ["e00", "Title e01", "Title e02", "why GPUs"]);
  const e01 = items[1]!;
  assert.equal(e01.date, "2026-12-04");
  assert.equal(e01.costUsd, 1.06);
  assert.equal(e01.cover, "/out/e01.jpg");
  assert.equal(e01.seconds, 55.4);
  assert.equal(items[3]!.cover, null);
});

test("drafts: a month's items, counts per day, and the latest day overall", () => {
  const items = draftsOf([made("2026-12-04", "e01"), made("2026-12-04-2", "e02"), made("2026-12-10", "e03"), made("2027-01-02", "e04")]);
  const m = draftsMonth(items, "2026-12");
  assert.deepEqual(m.items.map((d) => d.episode), ["e01", "e02", "e03"]);
  assert.deepEqual(m.days, { "2026-12-04": 2, "2026-12-10": 1 });
  assert.equal(m.latest, "2027-01-02");
  assert.deepEqual(draftsMonth(items, "2026-11").days, {});
});

test("drafts: time to make sums measured step times (not publish); old runs use the log, across midnight", () => {
  assert.deepEqual(makeTime({ log: [], timing: { video: { started: "x", ms: 400_000 }, script: { started: "x", ms: 60_000 }, cover: { started: "x", ms: 20_000 }, publish: { started: "x", ms: 9_000_000 } } }), { ms: 480_000, estimated: false });
  // Made before step timing existed, with only a later step timed: the measured times don't cover the making, so the log decides.
  assert.deepEqual(makeTime({ log: ["22:20:06 research: x", "22:33:29 cover: y"], timing: { approval: { started: "x", ms: 1 } } }), { ms: 803_000, estimated: true });
  assert.deepEqual(makeTime({ log: ["22:20:06 research: my normal 222 views", "22:33:29 cover: \"How\"", "22:33:35 approval: sent"] }), { ms: 803_000, estimated: true });
  assert.deepEqual(makeTime({ log: ["23:50:00 research: x", "00:05:00 cover: y"] }), { ms: 900_000, estimated: true });
  assert.deepEqual(makeTime({ log: ["10:00:00 research: x"] }), { ms: null, estimated: true });
});

test("drafts: status from approval, private draft, publish", () => {
  const a = (status: string) => ({ approval: { episode: "e01", version: 2, status, channel: "local", history: [] } });
  assert.equal(statusOf(made("2026-12-04", "e01")), "ready");
  assert.equal(statusOf(made("2026-12-04", "e01", a("asked"))), "waiting");
  assert.equal(statusOf(made("2026-12-04", "e01", a("edit-asked"))), "edit-asked");
  assert.equal(statusOf(made("2026-12-04", "e01", a("approved"))), "approved");
  assert.equal(statusOf(made("2026-12-04", "e01", { ...a("approved"), draft: { youtubeId: "abcdefghijk" } })), "private");
  assert.equal(statusOf(made("2026-12-04", "e01", { ...a("approved"), draft: { youtubeId: "abcdefghijk" }, publish: { mode: "pack" } })), "private");
  assert.equal(statusOf(made("2026-12-04", "e01", { ...a("approved"), publish: { mode: "upload", youtubeId: "abcdefghijk", postAt: "2026-12-07T13:30:00Z" } })), "scheduled");
  assert.equal(statusOf(made("2026-12-04", "e01", { ...a("approved"), publish: { mode: "pack", youtubeId: "abcdefghijk" } })), "on-youtube");
  assert.equal(statusOf(made("2026-12-04", "e01", { ...a("rejected"), draft: { youtubeId: "abcdefghijk" } })), "rejected");
  const [s] = draftsOf([made("2026-12-04", "e01", { ...a("approved"), publish: { mode: "upload", youtubeId: "abcdefghijk", postAt: "2026-12-07T13:30:00Z" } })]);
  assert.equal(s!.version, 2);
  assert.equal(s!.youtubeId, "abcdefghijk");
  assert.equal(s!.postAt, "2026-12-07T13:30:00Z");
});

test("pipeline timing: a step's time is saved, and re-runs add up from the first start", (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-timing-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const r = createStore(root).runState("2026-12-04");
  addTiming(r, "video", 1_000, 61_000);
  addTiming(r, "video", 100_000, 130_000);
  assert.deepEqual(r.timing, { video: { started: new Date(1_000).toISOString(), ms: 90_000 } });
});

test("GET /api/drafts: a month, the default month, and a bad month", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-drafts-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(new URL("../config.json", import.meta.url), join(root, "config.json"));
  const store = createStore(root);
  for (const [id, ep] of [["2026-11-20", "e01"], ["2026-11-20-2", "e02"]] as const) Object.assign(store.runState(id), made(id, ep)).save();
  const server = createDashboard({ store, root, env: {}, now: () => new Date("2026-12-04T10:00:00Z") });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // Nothing in December yet: the default is the latest month with videos.
  const d = (await (await fetch(`${base}/api/drafts`)).json()) as { month: string; days: Record<string, number>; items: { episode: string }[] };
  assert.equal(d.month, "2026-11");
  assert.deepEqual(d.days, { "2026-11-20": 2 });
  const dec = (await (await fetch(`${base}/api/drafts?month=2026-12`)).json()) as { items: unknown[]; latest: string };
  assert.deepEqual(dec.items, []);
  assert.equal(dec.latest, "2026-11-20");
  assert.equal((await fetch(`${base}/api/drafts?month=2026-13`)).status, 400);
});
