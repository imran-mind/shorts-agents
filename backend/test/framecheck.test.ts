import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parseVerdict, run, type FramecheckDeps } from "../src/agents/framecheck.ts";
import type { ScenePlan } from "../src/lib/scenes.ts";
import { cfg, createStore } from "../src/lib/store.ts";

test("parseVerdict reads the last CLEAN or FIXED line", () => {
  assert.deepEqual(parseVerdict("Looked at all 36 tiles.\nCLEAN"), { kind: "clean" });
  assert.deepEqual(parseVerdict("Done.\n**FIXED: line 12 icon is now a cross; line 0 highlights decode**"), {
    kind: "fixed", what: "line 12 icon is now a cross; line 0 highlights decode",
  });
  assert.equal(parseVerdict("I think it's fine").kind, "unclear");
});

const LINES = ["Your [A P I|API] leaks. Why?", "It only reads.", "and that's how I knew"];
const PLAN: ScenePlan = {
  mood: "tense",
  scenes: [
    { line: 0, scene: "QuestionCard", cueWord: "API", props: { question: "Why does it leak?" } },
    { line: 1, scene: "IconPop", cueWord: "reads", props: { icon: "check", label: "Read only" } },
    { line: 2, scene: "LoopEnd", cueWord: "knew", props: { text: "How I knew" } },
  ],
};

function setup(t: TestContext, edits: ((videoDir: string) => string)[]) {
  const root = mkdtempSync(join(tmpdir(), "shorts-framecheck-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const videoDir = join(root, "video");
  for (const d of ["src/plans", "src/scenes", "out/review"]) mkdirSync(join(videoDir, d), { recursive: true });
  writeFileSync(join(videoDir, "src", "plans", "e07.json"), JSON.stringify(PLAN));
  mkdirSync(join(videoDir, "src", "scripts"), { recursive: true });
  writeFileSync(join(videoDir, "src", "scripts", "e07.json"), JSON.stringify({ slug: "s-s", title: "T", lines: LINES, style: "neon", music: null }));
  writeFileSync(join(videoDir, "src", "plans", "e03.json"), "{}"); // another user's episode
  writeFileSync(join(videoDir, "src", "scenes", "IconPop.tsx"), "export const x = 1;\n");
  writeFileSync(join(videoDir, "out", "review", "e07.jpg"), "");
  const store = createStore(join(root, "data-root"));
  const calls: string[] = [];
  const prompts: string[] = [];
  let round = 0;
  const fakeWork = (async (text: string, opts: { allowedTools: string[]; disallowedTools?: string[]; cwd: string }) => {
    prompts.push(text);
    // E17: its own plan only; the scene library for the owner (no SHORTS_OWNER here: login off); others' files denied.
    assert.ok(opts.allowedTools.includes("Edit(./src/plans/e07.json)"));
    assert.ok(opts.allowedTools.includes("Edit(./src/scenes/**)"));
    assert.ok(!opts.allowedTools.some((x) => x === "Read" || x === "Edit" || x.startsWith("Edit(./src/scripts")));
    assert.deepEqual(opts.disallowedTools, ["Read(./**/e03.*)", "Read(./**/e03-*)"]);
    assert.equal(opts.cwd, videoDir);
    const edit = edits[round++] ?? (() => "CLEAN");
    return { text: edit(videoDir), usage: { usd: 0.1, ms: 9 } };
  }) as FramecheckDeps["work"];
  const fakeExec = (async (_cmd: string, args: string[]) => {
    calls.push(args.map((a) => a.replace(videoDir, "<video>").replaceAll("\\", "/")).join(" "));
    if (args[0] === "scripts/render.mjs") return JSON.stringify({ out: join(videoDir, "out", "e07-s-s.mp4"), mb: 12.3, renderSeconds: 60 });
    return "{}";
  }) as FramecheckDeps["exec"];
  const state = store.runState("2026-12-05");
  state.episode = "e07";
  state.script = { slug: "s-s", title: "T", lines: LINES };
  const deps: FramecheckDeps = { store: { cfg }, work: fakeWork, exec: fakeExec, videoDir };
  const planNow = () => JSON.parse(readFileSync(join(videoDir, "src", "plans", "e07.json"), "utf8")) as ScenePlan;
  return { state, deps, calls, prompts, planNow };
}

const setIcon = (icon: string) => (videoDir: string) => {
  const p = join(videoDir, "src", "plans", "e07.json");
  const plan = JSON.parse(readFileSync(p, "utf8")) as ScenePlan;
  const s = plan.scenes[1];
  if (s?.scene === "IconPop") s.props.icon = icon as "cross";
  writeFileSync(p, JSON.stringify(plan));
  return `Line 1 showed a check for a read-only hole.\nFIXED: line 1 icon is now ${icon}`;
};

test("clean on the first look: no sheet re-render, then the final render", async (t) => {
  const s = setup(t, [() => "All tiles fine.\nCLEAN"]);
  await run(s.state, s.deps);
  assert.match(s.prompts[0] ?? "", /contact sheet image: out\/review\/e07\.jpg/);
  assert.deepEqual(s.calls, ["scripts/render.mjs e07"]);
  assert.deepEqual((s.state.framecheck as { rounds: unknown[] }).rounds, [{ round: 1, verdict: "CLEAN" }]);
  assert.deepEqual((s.state.render as { mb: number }).mb, 12.3);
});

test("a valid fix is kept, the sheet re-rendered, and the next round checks again", async (t) => {
  const s = setup(t, [setIcon("cross"), () => "CLEAN"]);
  await run(s.state, s.deps);
  const scene = s.planNow().scenes[1];
  assert.equal(scene?.scene === "IconPop" && scene.props.icon, "cross");
  assert.deepEqual(s.calls, ["scripts/sheet.mjs e07", "scripts/render.mjs e07"]);
  assert.deepEqual((s.state.framecheck as { rounds: { verdict: string }[] }).rounds.map((r) => r.verdict), ["FIXED: line 1 icon is now cross", "CLEAN"]);
});

test("a fix that breaks the plan is reverted and the loop stops", async (t) => {
  const s = setup(t, [setIcon("apple-logo")]);
  await run(s.state, s.deps);
  const scene = s.planNow().scenes[1];
  assert.equal(scene?.scene === "IconPop" && scene.props.icon, "check");
  assert.match(s.state.log.join("\n"), /round 1 FIXED: line 1 icon is now apple-logo — reverted: the plan no longer matches/);
  assert.deepEqual(s.calls, ["scripts/render.mjs e07"]);
});

test("changed script words are reverted", async (t) => {
  const s = setup(t, [
    (videoDir) => {
      writeFileSync(join(videoDir, "src", "scripts", "e07.json"), JSON.stringify({ lines: ["new words"] }));
      return "FIXED: shortened line 0";
    },
  ]);
  await run(s.state, s.deps);
  assert.match(s.state.log.join("\n"), /reverted: the script's words changed/);
  assert.deepEqual(JSON.parse(readFileSync(join(s.deps.videoDir as string, "src", "scripts", "e07.json"), "utf8")).lines, LINES);
});

test("a changed scene component must type-check", async (t) => {
  const s = setup(t, [
    (videoDir) => {
      writeFileSync(join(videoDir, "src", "scenes", "IconPop.tsx"), "export const x = 2;\n");
      return "FIXED: moved the badge";
    },
    () => "CLEAN",
  ]);
  await run(s.state, s.deps);
  assert.deepEqual(s.calls, ["<video>/node_modules/typescript/bin/tsc --noEmit", "scripts/sheet.mjs e07", "scripts/render.mjs e07"]);
});

test("rounds stop at video.maxFixRounds", async (t) => {
  const s = setup(t, [setIcon("cross"), setIcon("lock"), setIcon("bug")]);
  await run(s.state, s.deps);
  assert.equal(s.prompts.length, cfg().video.maxFixRounds);
});
