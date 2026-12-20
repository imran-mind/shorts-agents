import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { checkMeta, run, startEarlyMeta, tidyMeta, type CoverDeps } from "../src/agents/cover.ts";
import type { ask } from "../src/lib/llm.ts";
import type { Meta } from "../src/lib/schemas.ts";
import { cfg, createStore } from "../src/lib/store.ts";

const LINES = ["Your [jason web token|JWT] is readable. Why?", "It only reads.", "Use VERIFY instead.", "and that's how I knew"];
const NO_GUIDE = { keyword: "GUIDE", link: "" };
const GOOD: Meta = {
  title: "Your JWT check accepts forged tokens",
  description: "One pasted line lets anyone be admin.\nThe fix isn't where you'd look.",
  hashtags: ["#shorts", "#jwt", "#webdev"],
  tags: ["jwt", "node", "express", "auth", "security", "jsonwebtoken", "backend", "web development"],
  pinnedComment: "Have you ever shipped jwt.decode by mistake?",
  coverLine: 1,
};

test("good metadata passes; acronyms and the script's own capitals are allowed", () => {
  assert.deepEqual(checkMeta(GOOD, LINES), []);
  assert.deepEqual(checkMeta({ ...GOOD, title: "Use VERIFY, not decode, for your JWT" }, LINES), []);
});

test("every rule is checked", () => {
  const bad: Meta = {
    title: "This SHOCKING bug lets ANYONE become admin on your server in seconds flat",
    description: "Just one line.",
    hashtags: ["#jwt", "web dev"],
    tags: ["a", "b"],
    pinnedComment: " ",
    coverLine: 3,
  };
  assert.deepEqual(checkMeta(bad, LINES), [
    "title has 73 characters; it must be under 60",
    "title has ALL-CAPS words that aren't acronyms: SHOCKING, ANYONE",
    "description has 1 lines; it must have exactly 2",
    "2 hashtags; use 3 to 5",
    "hashtags must be # plus one word: web dev",
    "hashtags must include #shorts",
    "2 tags; use 8 to 12",
    "pinned comment is empty",
    "coverLine 3 must be a line from 0 to 2 (not the last line)",
  ]);
});

test("tidyMeta trims, adds # and lower-cases tags without duplicates", () => {
  const t = tidyMeta({ ...GOOD, title: "  A  title ", hashtags: ["shorts", "#jwt"], tags: ["JWT", "#jwt", " node "] });
  assert.deepEqual([t.title, t.hashtags, t.tags], ["A title", ["#shorts", "#jwt"], ["jwt", "node"]]);
});

function setup(t: TestContext, answers: Meta[]) {
  const root = mkdtempSync(join(tmpdir(), "shorts-cover-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root);
  store.posted.set([{ episode: "e01", title: "Old title one" }]);
  const prompts: string[] = [];
  const calls: string[][] = [];
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }) => {
    prompts.push(text);
    return { data: schema.parse(answers[prompts.length - 1] ?? answers.at(-1)), usage: { usd: 0.02, ms: 3 } };
  }) as typeof ask;
  const fakeExec = (async (_c: string, args: string[]) => {
    calls.push(args);
    return JSON.stringify({ cover: "C:/video/out/e02-cover.jpg", frame: 333, kb: 90 });
  }) as CoverDeps["exec"];
  const state = store.runState("2026-12-05");
  state.episode = "e02";
  state.script = { slug: "s-s", title: "T", lines: LINES };
  state.topic = { topic: "jwt decode", fromMap: true, angle: "a", twist: "decode doesn't verify", why: "w" };
  return { state, deps: { store: { ...store, cfg }, ask: fakeAsk, exec: fakeExec, videoDir: root } as CoverDeps, prompts, calls };
}

test("cover writes the metadata and renders the cover from the chosen line, with one retry", async (t) => {
  const s = setup(t, [{ ...GOOD, hashtags: ["#jwt"] }, GOOD]);
  await run(s.state, s.deps);
  assert.equal(s.prompts.length, 2);
  assert.match(s.prompts[0] ?? "", /^0: Your JWT is readable\. Why\?$/m);
  assert.match(s.prompts[0] ?? "", /- Old title one/);
  assert.match(s.prompts[1] ?? "", /- 1 hashtags; use 3 to 5/);
  assert.deepEqual(s.calls, [["scripts/cover.mjs", "e02", "1"]]);
  const meta = s.state.meta as Meta & { cover: string; coverFrame: number };
  assert.deepEqual([meta.title, meta.cover, meta.coverFrame], [GOOD.title, "C:/video/out/e02-cover.jpg", 333]);
});

test("S22.8: a 16:9 video is not a Short — no #shorts is required, and none is allowed", () => {
  const desk = { ...GOOD, hashtags: ["#jwt", "#webdev", "#security"] };
  assert.deepEqual(checkMeta(desk, LINES, false), []);
  assert.deepEqual(checkMeta(desk, LINES, true), ["hashtags must include #shorts"]);
  assert.deepEqual(checkMeta({ ...desk, hashtags: ["#jwt", "#webdev", "#Short"] }, LINES, false), ["this is a 16:9 video, not a Short: no #shorts hashtag"]);
  // tidyMeta drops it (and a "shorts" search tag) without a retry; a reel keeps it.
  const t = tidyMeta({ ...GOOD, hashtags: ["#shorts", "#jwt", "#webdev", "#node"], tags: [...GOOD.tags, "Shorts"] }, false);
  assert.deepEqual(t.hashtags, ["#jwt", "#webdev", "#node"]);
  assert.ok(!t.tags.includes("shorts"));
  assert.ok(tidyMeta(GOOD).hashtags.includes("#shorts"));
});

test("S22.8: the cover step of a 16:9 run asks for a regular video and posts without #shorts", async (t) => {
  const s = setup(t, [{ ...GOOD, hashtags: ["#shorts", "#jwt", "#webdev", "#node"] }]);
  s.state.layout = "desktop";
  await run(s.state, s.deps);
  assert.equal(s.prompts.length, 1); // #shorts is tidied away, no retry
  assert.match(s.prompts[0] ?? "", /one regular YouTube video \(horizontal, 16:9; not a Short\)/);
  assert.match(s.prompts[0] ?? "", /Never #shorts/);
  assert.deepEqual((s.state.meta as Meta).hashtags, ["#jwt", "#webdev", "#node"]);
  // A reel run still asks for #shorts.
  const r = setup(t, [GOOD]);
  await run(r.state, r.deps);
  assert.match(r.prompts[0] ?? "", /one YouTube Short \(vertical, 9:16\)/);
  assert.match(r.prompts[0] ?? "", /one of them #shorts/);
});

test("cover (S41.2): the title and caption written beside the video are used, with their retry note and cost", async (t) => {
  const s = setup(t, [{ ...GOOD, hashtags: ["#jwt"] }, GOOD]);
  startEarlyMeta(s.state, s.deps);
  await run(s.state, s.deps);
  assert.equal(s.prompts.length, 2); // the early try and its retry, nothing more
  assert.equal((s.state.meta as Meta).title, GOOD.title);
  assert.deepEqual(s.state.costs.map((c) => c.step), ["cover", "cover"]);
  assert.match(s.state.log.join("\n"), /cover: try 1 broke 2 rule/);
});
