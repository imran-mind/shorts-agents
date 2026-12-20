// The AI faceless story through the video, frame check and edit steps (E43): Claude, fal.ai, the voice and Remotion are fakes.
import { snapshotFor } from "../src/lib/templates.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { editEpisode, type EditDeps } from "../src/agents/edit.ts";
import { run as framecheck, type FramecheckDeps } from "../src/agents/framecheck.ts";
import { run as video, type VideoDeps } from "../src/agents/video.ts";
import { spendThisMonth } from "../src/api/state.ts";
import { generateImages, type ImageJob } from "../src/lib/images.ts";
import type { FacelessPlan } from "../src/lib/scenes.ts";
import { cfg, createStore } from "../src/lib/store.ts";
import { venvPython } from "../src/lib/video.ts";

const LINES = Array.from({ length: 14 }, (_, i) => (i === 13 ? "So one click turns into two orders when the server forgets it." : `line ${i} says something about servers and their retries in production today, sure.`));
const THINGS = ["harbour", "archive", "desert", "forest", "tower", "tunnel", "bridge", "market", "library", "glacier", "rooftop", "garden"];
const BOARD = { mood: "calm", visualAnchor: "A small robot in a blue city", scenes: THINGS.map((x, i) => ({ scene: i + 1, imagePrompt: `The robot at a ${x}` })) };

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shorts-faceless-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const videoDir = join(root, "video");
  for (const d of ["src/plans", "src/scenes", "tts/.venv/Scripts", "tts/.venv/bin", "out/review"]) mkdirSync(join(videoDir, d), { recursive: true });
  writeFileSync(venvPython(videoDir), "");
  const store = createStore(join(root, "data-root"));
  const state = store.runState("2026-12-05");
  Object.assign(state, { template: snapshotFor({ video: "ai-faceless-story" }), visualStyle: "anime", style: "ai_faceless_story", script: { slug: "s-s", title: "T", lines: [...LINES], words: 182 }, factcheck: { pass: true }, meta: { coverLine: 2 } });
  const drawn: ImageJob[][] = [];
  const calls: string[] = [];
  let boards = 0;
  const env = { MOCK_IMAGE_GEN: "true" };
  const exec = (async (_c: string, args: string[]) => {
    calls.push(args[0]!);
    if (args[0] === "tts/voice.py") return JSON.stringify({ duration: 55, words: 182, fallbackLines: [] });
    if (args[0] === "scripts/render.mjs") return JSON.stringify({ out: "x.mp4", mb: 9, renderSeconds: 1 });
    if (args[0] === "scripts/cover.mjs") return JSON.stringify({ cover: "c.jpg", frame: 1 });
    return JSON.stringify({ sheet: join(videoDir, "out", "review", "e01.jpg") });
  }) as VideoDeps["exec"];
  const ask = (async (_p: string, schema: { parse(v: unknown): unknown }) => (boards++, { data: schema.parse(BOARD), usage: { usd: 0.01, ms: 1 } })) as unknown as VideoDeps["ask"];
  const images = (async (jobs: ImageJob[], d: Parameters<typeof generateImages>[1]) => (drawn.push(jobs), generateImages(jobs, d))) as typeof generateImages;
  const planFile = join(videoDir, "src", "plans", "e01.json");
  const plan = () => JSON.parse(readFileSync(planFile, "utf8")) as FacelessPlan;
  const change = (f: (p: FacelessPlan) => void, answer: string) => (async () => {
    const p = plan();
    f(p);
    writeFileSync(planFile, JSON.stringify(p));
    return { text: answer, usage: { usd: 0.1, ms: 1 } };
  }) as unknown as FramecheckDeps["work"];
  const videoDeps: VideoDeps = { store: { ...store, cfg }, ask, exec, videoDir, env, images };
  const editDeps = (work: EditDeps["work"]): EditDeps => ({ store: { cfg }, work, ask, exec, factcheck: async () => {}, videoDir, env, images });
  return { store, state, videoDir, drawn, calls, boards: () => boards, plan, change, videoDeps, editDeps, frameDeps: (work: FramecheckDeps["work"]): FramecheckDeps => ({ store: { cfg }, work, exec, videoDir, env: { ...env, ANTHROPIC_API_KEY: "k" } }) };
}

test("video: storyboard, 12 pictures and voice, a plan covering every line, the cost line; a re-run reuses them", async (t) => {
  const s = setup(t);
  await video(s.state, s.videoDeps);
  const p = s.plan();
  assert.equal(p.scenes.length, 12);
  assert.deepEqual([p.scenes[0]!.from, p.scenes.at(-1)!.to], [0, 13]);
  for (const x of p.scenes) assert.ok(existsSync(join(s.videoDir, "public", x.image)));
  assert.match(s.drawn[0]![0]!.prompt, /^The robot at a harbour\. Consistent world: A small robot in a blue city\. high-budget modern anime/);
  assert.match(s.state.log.join("\n"), /12 pictures \(anime\), images \$0\.00 \(MOCK_IMAGE_GEN\)/);
  assert.equal((s.state.video as { images: unknown[] }).images.length, 12);
  assert.deepEqual(s.calls, ["tts/voice.py", "scripts/sheet.mjs"]);

  await video(s.state, s.videoDeps);
  assert.deepEqual([s.boards(), s.drawn.length], [1, 1], "nothing paid twice");
  s.state.visualStyle = "comic_noir";
  await video(s.state, s.videoDeps);
  assert.deepEqual([s.boards(), s.drawn.length], [2, 2]);
});

test("video: a failed voice or pictures fail the step, and pictures already paid for are in the cost", async (t) => {
  const s = setup(t);
  const broke = (async () => { throw Object.assign(new Error("fal.ai refused the key"), { usd: 0.02 }); }) as unknown as typeof generateImages;
  await assert.rejects(video(s.state, { ...s.videoDeps, images: broke }), /refused the key/);
  assert.deepEqual(s.state.costs.filter((c) => c.step === "images").map((c) => c.usd), [0.02]);
  assert.equal(spendThisMonth(s.store, new Date("2026-12-09T00:00:00")).claude, 0.01, "pictures aren't Claude spend");
});

test("frame check: a broken picture can borrow a neighbour's; changed prompts or another episode's file are reverted", async (t) => {
  const s = setup(t);
  await video(s.state, s.videoDeps);
  let n = 0;
  const once = (w: FramecheckDeps["work"]) => (async (...a: Parameters<FramecheckDeps["work"]>) => (n++ ? { text: "CLEAN", usage: { usd: 0, ms: 0 } } : w(...a))) as FramecheckDeps["work"];
  await framecheck(s.state, s.frameDeps(once(s.change((p) => void (p.scenes[3]!.image = p.scenes[2]!.image), "FIXED: scene 4 was blank"))));
  assert.equal(s.plan().scenes[3]!.image, "images/e01-03.png");
  assert.match((s.state.video as { images: { file: string }[] }).images[3]!.file, /e01-03\.png$/);
  await framecheck(s.state, s.frameDeps(s.change((p) => void (p.scenes[0]!.prompt = "A cat"), "FIXED: better")));
  assert.equal(s.plan().scenes[0]!.prompt, "The robot at a harbour");
  await framecheck(s.state, s.frameDeps(s.change((p) => void (p.scenes[0]!.image = "images/e02-01.png"), "FIXED: better")));
  assert.equal(s.plan().scenes[0]!.image, "images/e01-01.png");
});

test("edit: only the changed picture is drawn again, under a new name; a new look draws all; a bad prompt is reverted", async (t) => {
  const s = setup(t);
  await video(s.state, s.videoDeps);
  await editEpisode(s.state, "show a cat", s.editDeps(s.change((p) => void (p.scenes[4]!.prompt = "A cat on a tower"), "CHANGED: a cat")));
  assert.deepEqual(s.drawn[1]!.map((j) => j.name), ["e01-05-2"]);
  assert.equal(s.plan().scenes[4]!.image, "images/e01-05-2.png");
  await editEpisode(s.state, "make it 3D", s.editDeps(s.change((p) => void (p.visualStyle = "pixar_3d"), "CHANGED: 3D")));
  assert.equal(s.drawn[2]!.length, 12);
  assert.match(s.drawn[2]![0]!.prompt, /3D Pixar/);
  await assert.rejects(editEpisode(s.state, "add a title", s.editDeps(s.change((p) => void (p.scenes[0]!.prompt = "Big text on a wall"), "CHANGED: title"))), /picture 1's prompt mentions "text"/);
  assert.equal(s.drawn.length, 3);
  assert.equal(s.plan().scenes[0]!.prompt, "The robot at a harbour");
});
