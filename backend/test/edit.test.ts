import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { approvalOf, run as approvalRun } from "../src/agents/approval.ts";
import { editEpisode, parseChanged, type EditDeps } from "../src/agents/edit.ts";
import type { ScenePlan } from "../src/lib/scenes.ts";
import { cfg, createStore } from "../src/lib/store.ts";
import type { Telegram } from "../src/lib/telegram.ts";
import { venvPython } from "../src/lib/video.ts";
import { Paused } from "../src/pipeline.ts";

test("parseChanged reads the CHANGED line", () => {
  assert.equal(parseChanged("Edited the plan.\nCHANGED: line 1 now shows a lock"), "line 1 now shows a lock");
  assert.equal(parseChanged("did a thing"), "did a thing");
});

// 14 lines of 13 words (182 words); the last the takeaway.
const LINES = Array.from({ length: 14 }, (_, i) =>
  i === 13 ? "So one click turns into two orders when the server forgets it." : `line ${i} says something about servers and their retries in production today, sure.`,
);
const PLAN: ScenePlan = {
  mood: "calm",
  scenes: LINES.map((_, i) =>
    i === 13
      ? { line: i, scene: "Takeaway" as const, cueWord: "orders", props: { text: "One key, one order" } }
      : { line: i, scene: "IconPop" as const, cueWord: "servers", props: { icon: "server" as const, label: `L${i}` } },
  ),
};

function setup(t: TestContext, change: (videoDir: string) => string) {
  const root = mkdtempSync(join(tmpdir(), "shorts-edit-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const videoDir = join(root, "video");
  for (const d of ["src/plans", "src/scenes", "tts/.venv/Scripts", "tts/.venv/bin"]) mkdirSync(join(videoDir, d), { recursive: true });
  writeFileSync(venvPython(videoDir), "");
  writeFileSync(join(videoDir, "src", "plans", "e05.json"), JSON.stringify(PLAN));
  writeFileSync(join(videoDir, "src", "scripts.json"), JSON.stringify({ e05: { slug: "s-s", title: "T", lines: LINES, style: "neon", music: null } }));
  writeFileSync(join(videoDir, "src", "scenes", "IconPop.tsx"), "export const x = 1;\n");
  const store = createStore(join(root, "data-root"));
  const calls: string[] = [];
  let factchecks = 0;
  const deps: EditDeps = {
    store: { cfg },
    work: (async () => ({ text: change(videoDir), usage: { usd: 0.3, ms: 1 } })) as unknown as EditDeps["work"],
    ask: (async (_p: string, schema: { parse(v: unknown): unknown }) => ({ data: schema.parse(PLAN), usage: { usd: 0, ms: 0 } })) as unknown as EditDeps["ask"],
    exec: (async (_c: string, args: string[]) => {
      calls.push(args[0]?.includes("tsc") ? "tsc" : args.slice(0, 2).join(" "));
      if (args[0] === "scripts/render.mjs") return JSON.stringify({ out: "C:/v/out/e05-s-s.mp4", mb: 10 });
      if (args[0] === "scripts/cover.mjs") return JSON.stringify({ cover: "C:/v/out/e05-cover.jpg", frame: 99 });
      if (args[0] === "scripts/sheet.mjs") return JSON.stringify({ sheet: "C:/v/out/review/e05.jpg" });
      return JSON.stringify({ duration: 60, words: 182, fallbackLines: [] });
    }) as EditDeps["exec"],
    factcheck: async () => void factchecks++,
    videoDir,
  };
  const state = store.runState("2026-12-05");
  Object.assign(state, { episode: "e05", script: { slug: "s-s", title: "T", lines: [...LINES], words: 182 }, meta: { coverLine: 2 }, factcheck: { pass: true }, virality: { total: 70 } });
  return { state, deps, calls, videoDir, factchecks: () => factchecks, store };
}

const planPath = (videoDir: string) => join(videoDir, "src", "plans", "e05.json");
// The setup writes the old shared scripts.json: the edit splits it into one file per episode first (E17).
const scriptsPath = (videoDir: string) => join(videoDir, "src", "scripts", "e05.json");

test("a visual edit changes the plan, then sheet, MP4 and cover are re-rendered", async (t) => {
  const s = setup(t, (videoDir) => {
    const plan = JSON.parse(readFileSync(planPath(videoDir), "utf8")) as ScenePlan;
    const scene = plan.scenes[1];
    if (scene?.scene === "IconPop") scene.props.icon = "lock";
    writeFileSync(planPath(videoDir), JSON.stringify(plan));
    return "CHANGED: line 1 now shows a lock";
  });
  assert.equal(await editEpisode(s.state, "make line 1 a lock", s.deps), "line 1 now shows a lock");
  assert.deepEqual(s.calls, ["scripts/sheet.mjs e05", "scripts/render.mjs e05", "scripts/cover.mjs e05"]);
  assert.deepEqual(s.state.virality, { total: 70 }, "same words, same score (S41.7)");
  assert.equal(s.factchecks(), 0);
  assert.deepEqual([(s.state.render as { mp4: string }).mp4, (s.state.meta as { cover: string }).cover], ["C:/v/out/e05-s-s.mp4", "C:/v/out/e05-cover.jpg"]);
});

test("changed words: script rules, fact check, voice, then render", async (t) => {
  const s = setup(t, (videoDir) => {
    const scripts = JSON.parse(readFileSync(scriptsPath(videoDir), "utf8"));
    scripts.lines[3] = "line 3 says something about servers and their retries in staging today, sure.";
    writeFileSync(scriptsPath(videoDir), JSON.stringify(scripts));
    return "CHANGED: line 3 now says staging";
  });
  await editEpisode(s.state, "say staging in line 3", s.deps);
  assert.equal(s.factchecks(), 1);
  assert.deepEqual(s.calls[0], "tts/voice.py e05");
  assert.match((s.state.script as { lines: string[] }).lines[3] ?? "", /staging/);
  assert.equal(s.state.virality, undefined, "the old words' virality score is dropped (S41.7)");
});

test("a rule-breaking word change is reverted, files and run alike", async (t) => {
  const s = setup(t, (videoDir) => {
    const scripts = JSON.parse(readFileSync(scriptsPath(videoDir), "utf8"));
    scripts.lines = scripts.lines.slice(0, 5);
    writeFileSync(scriptsPath(videoDir), JSON.stringify(scripts));
    return "CHANGED: cut it down";
  });
  await assert.rejects(editEpisode(s.state, "make it much shorter", s.deps), /couldn't be applied: the new script breaks the rules/);
  assert.equal(JSON.parse(readFileSync(scriptsPath(s.videoDir), "utf8")).lines.length, 14);
  assert.ok(!existsSync(join(s.videoDir, "src", "scripts.json"))); // split once, then gone
  assert.equal((s.state.script as { lines: string[] }).lines.length, 14);
  assert.deepEqual(s.calls, []);
});

test("an edit that changes nothing is an error", async (t) => {
  const s = setup(t, () => "CHANGED: nothing to do");
  await assert.rejects(editEpisode(s.state, "make it better", s.deps), /didn't change anything/);
});

test("approval: a failed edit tells me why and puts the same version back", async (t) => {
  const s = setup(t, () => "CHANGED: x");
  const sent: string[] = [];
  const tg = { configured: () => true, notify: async (m: string) => (sent.push(m), 1) } as unknown as Telegram;
  s.state.approval = { episode: "e05", version: 1, status: "edit", channel: "telegram", editRequest: "make it pop", history: [] };
  s.state.render = { mp4: "x.mp4" };
  await assert.rejects(
    approvalRun(s.state, { store: { cfg }, tg: () => tg, now: () => new Date("2026-12-05T10:00:00Z"), edit: async () => { throw new Error("The edit didn't change anything"); } }),
    Paused,
  );
  assert.deepEqual([approvalOf(s.state)?.status, approvalOf(s.state)?.version], ["asked", 1]);
  assert.match(sent[0] ?? "", /I couldn't make that edit to e05: The edit didn't change anything\nv1 is still waiting/);
});
