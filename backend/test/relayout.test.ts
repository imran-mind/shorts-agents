// S22.7: switching a waiting video to the other layout.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { metaForLayout, relayoutEpisode, relayoutProblem } from "../src/agents/relayout.ts";
import { readScript, writeScript } from "../src/lib/episodefiles.ts";
import { createStore, ROOT } from "../src/lib/store.ts";
import { relayoutLocally } from "../src/tick.ts";
import { approvalOf } from "../src/agents/approval.ts";
import type { Meta } from "../src/lib/schemas.ts";

const CFG = { video: { layout: "reel" } } as Parameters<typeof relayoutProblem>[2];
const waiting = { episode: "e04", render: { mp4: "x.mp4" }, approval: { status: "asked" } };
const META: Meta = { title: "T", description: "a\nb", hashtags: ["#shorts", "#api", "#web"], tags: ["api", "shorts", "web"], pinnedComment: "Hi?", coverLine: 1 };

test("relayout: only a finished video that waits for a decision, and only to another layout", () => {
  assert.equal(relayoutProblem(waiting, "desktop", CFG), null);
  assert.equal(relayoutProblem({ ...waiting, approval: { status: "edit-asked" } }, "desktop", CFG), null);
  assert.match(relayoutProblem(waiting, "reel", CFG)!, /already Reel 9:16/);
  assert.match(relayoutProblem({ ...waiting, layout: "desktop" }, "desktop", CFG)!, /already Desktop 16:9/);
  assert.match(relayoutProblem(waiting, "square", CFG)!, /Pick a layout/);
  assert.match(relayoutProblem({ ...waiting, render: undefined }, "desktop", CFG)!, /isn't rendered yet/);
  assert.match(relayoutProblem({ ...waiting, expired: { at: "x" } }, "desktop", CFG)!, /files were deleted/);
  assert.match(relayoutProblem({ ...waiting, draft: { youtubeId: "abc" } }, "desktop", CFG)!, /already on YouTube/);
  for (const status of ["approved", "edit", "retry", "relayout", "rejected"])
    assert.match(relayoutProblem({ ...waiting, approval: { status } }, "desktop", CFG)!, /only while it waits/, status);
});

test("relayout: hashtags follow the layout (#shorts on a reel only, at most 5)", () => {
  const desk = metaForLayout(META, false);
  assert.deepEqual([desk.hashtags, desk.tags], [["#api", "#web"], ["api", "web"]]);
  assert.deepEqual(metaForLayout(desk, true).hashtags, ["#shorts", "#api", "#web"]);
  assert.deepEqual(metaForLayout({ ...META, hashtags: ["#a", "#b", "#c", "#d", "#e"] }, true).hashtags, ["#shorts", "#a", "#b", "#c", "#d"]);
  assert.deepEqual(metaForLayout(META, true).hashtags, META.hashtags);
});

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shorts-relayout-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  const store = createStore(root);
  writeScript(root, "e04", { slug: "a-b", title: "T", lines: ["one", "two"], style: "neon", music: null });
  const run = store.runState("2026-12-08");
  Object.assign(run, {
    episode: "e04",
    video: { duration: 30, scenes: ["BigText"] },
    render: { mp4: "old.mp4", mb: 1, sheet: "old.jpg" },
    meta: { ...META, cover: "old-cover.jpg" },
    approval: { episode: "e04", version: 1, status: "asked", channel: "local", history: [] },
  });
  run.save();
  const calls: string[] = [];
  let fail = "";
  const exec = (async (_c: string, args: string[]) => {
    calls.push(args.join(" "));
    if (fail && args[0]?.includes(fail)) throw new Error(`${fail} broke`);
    if (args[0] === "scripts/sheet.mjs") return JSON.stringify({ sheet: "new.jpg" });
    if (args[0] === "scripts/render.mjs") return JSON.stringify({ out: "new.mp4", mb: 2 });
    return JSON.stringify({ cover: "new-cover.jpg", frame: 40 });
  }) as Parameters<typeof relayoutEpisode>[2] extends infer D ? D extends { exec: infer E } ? E : never : never;
  const deps = { store: { cfg: () => ({ ...store.cfg(), video: { ...store.cfg().video, layout: "reel" as const } }) }, exec, videoDir: root };
  return { root, store, run, calls, deps, failOn: (s: string) => (fail = s) };
}

test("relayout: same script, voice and plan; a new sheet, MP4 and cover in the new layout, no AI call", async (t) => {
  const s = setup(t);
  const what = await relayoutEpisode(s.run, "desktop", s.deps);
  assert.equal(what, "switched from 9:16 to Desktop 16:9 (same script, voice and scenes)");
  assert.deepEqual(s.calls, ["scripts/sheet.mjs e04", "scripts/render.mjs e04", "scripts/cover.mjs e04 1"]); // no voice, no planner
  assert.equal(readScript(s.root, "e04")?.layout, "desktop");
  assert.deepEqual(readScript(s.root, "e04")?.lines, ["one", "two"]);
  assert.equal(s.run.layout, "desktop");
  assert.equal((s.run.video as { layout: string }).layout, "desktop");
  assert.deepEqual(s.run.render, { mp4: "new.mp4", mb: 2, sheet: "new.jpg" });
  const meta = s.run.meta as Meta & { cover: string };
  assert.deepEqual([meta.cover, meta.hashtags], ["new-cover.jpg", ["#api", "#web"]]);
  assert.equal(s.run.costUsd, 0);
});

test("relayout: a failed render leaves the waiting video as it was", async (t) => {
  const s = setup(t);
  s.failOn("render");
  await assert.rejects(relayoutEpisode(s.run, "desktop", s.deps), /render broke/);
  assert.equal(readScript(s.root, "e04")?.layout, "reel");
  assert.equal(s.run.layout, undefined);
  assert.deepEqual((s.run.render as { mp4: string }).mp4, "old.mp4");
});

test("relayout: asking for it marks the approval, which keeps its history", (t) => {
  const s = setup(t);
  const run = relayoutLocally(s.store, "e04", "desktop", new Date("2026-12-08T10:00:00Z"));
  const a = approvalOf(run)!;
  assert.deepEqual([a.status, a.layoutTo, a.history.at(-1)?.status], ["relayout", "desktop", "relayout"]);
  assert.throws(() => relayoutLocally(s.store, "e04", "desktop", new Date()), /only while it waits/);
  assert.throws(() => relayoutLocally(s.store, "e99", "desktop", new Date()), /No run made e99/);
});
