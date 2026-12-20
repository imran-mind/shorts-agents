import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppState } from "@contract";
import { EDGES, NODES, restartQuestion, restartTopic, statusOf, wire, wireClass } from "./graph.ts";
import { append, classify } from "./terminal.ts";

test("graph: every edge joins two known nodes", () => {
  const ids = new Set(NODES.map((n) => n.id));
  for (const e of EDGES) assert.ok(ids.has(e.a) && ids.has(e.b), `${e.a} → ${e.b}`);
});

test("wire: level nodes join side to side; stacked nodes top to bottom; arcs go over", () => {
  assert.match(wire({ x: 0, y: 0 }, [100, 40], { x: 200, y: 10 }, [100, 40]).d, /^M100,20 /);
  assert.match(wire({ x: 0, y: 0 }, [100, 40], { x: 0, y: 200 }, [100, 40]).d, /^M50,40 /);
  assert.equal(wire({ x: 0, y: 100 }, [100, 40], { x: 300, y: 100 }, [100, 40], true).ly, 44);
});

test("statusOf: done, waiting for you, running only while a job runs, summaries", () => {
  const S = {
    run: { date: "2026-12-04", done: ["research", "hooks", "strategy", "script"], current: "factcheck", failed: null, log: [], costUsd: 0, costs: [], episode: "e04", script: { slug: "x", title: "T", lines: ["a", "b"], words: 9 }, approval: { episode: "e04", version: 1, status: "asked", channel: "local", history: [] } },
    job: null,
    stores: { posted: [], hookBankCount: 2, contentMap: [], lessons: [], hookBank: [] },
    rules: { hit: 3, flop: 0.5, verdictDay: 3 },
  } as unknown as AppState;
  let { st, sub } = statusOf(S);
  assert.equal(st.script, "done");
  assert.equal(st.factcheck, undefined);
  assert.equal(st.approval, "you");
  assert.equal(st.trigger, "done");
  assert.equal(sub.script, "2 lines, 9 words");
  assert.equal(sub.approval, "waiting for you · v1");
  ({ st } = statusOf({ ...S, job: { cmd: "run", started: "" } } as AppState));
  assert.equal(st.factcheck, "running");
  assert.equal(wireClass("done", "you", EDGES[0]!, false).live, true);
});

test("terminal: lines split across chunks join; colours by kind; ANSI stripped", () => {
  let t = append({ lines: [], open: "" }, "> rese");
  assert.equal(t.lines.length, 0);
  t = append(t, "arch\nfetch failed to reach one source\n  cost: $0.31\nDone. \x1b[32mok\x1b[0m\n");
  assert.deepEqual(t.lines.map((l) => l.cls), ["step", "bad", "dim", "good"]);
  assert.equal(t.lines[0]!.text, "research");
  assert.equal(t.lines[3]!.text, "Done. ok");
  assert.equal(classify("autorun: 2 ideas").cls, "auto");
});

test("terminal: live lines from Claude and research get their own colours", () => {
  const cls = (l: string) => classify(l).cls;
  assert.equal(cls('  🔎 web search "error handling in Rust"'), "tool"); // "error" in a search is not an error
  assert.equal(cls("  📄 reading arxiv.org/abs/2005.11401"), "tool");
  assert.equal(cls("  ▸ Claude (sonnet): writing the script…"), "tool");
  assert.equal(cls("  $ node scripts/sheet.mjs e07"), "tool");
  assert.equal(cls("  ✓ Claude done in 41 s · $0.09 · 6 tool uses"), "good");
  assert.equal(cls('  ★ outlier "What is RAG" 94k views (11.6×)'), "good");
  assert.equal(cls("  ✗ WebFetch failed: 403 Forbidden"), "bad");
  assert.equal(cls("  … still working (45 s)"), "dim");
  assert.equal(cls("  · skipped 2 outliers on topics I've already made"), "dim");
});

test("restartTopic: the owner's topic first, then the run's pick, else none; restartQuestion names it", () => {
  assert.equal(restartTopic({ requestedTopic: " What are  tokens ", topic: { topic: "picked" } }), "What are tokens");
  assert.equal(restartTopic({ topic: { topic: "what is a RAG pipeline" } }), "what is a RAG pipeline");
  assert.equal(restartTopic({ requestedTopic: "  " }), undefined);
  assert.equal(restartTopic(null), undefined);
  assert.equal(restartTopic({ requestedTopic: "x".repeat(400) })?.length, 300);
  assert.match(restartQuestion("RAG"), /^Start a new run from the first step about "RAG"\? It makes a video/);
  assert.match(restartQuestion(undefined), /on a topic the AI picks\?/);
});

test("statusOf (S41.3): every step in `running` shows running; the safety check sits beside the fact check", () => {
  const S = {
    run: { date: "2026-12-20", done: ["research", "hooks", "strategy", "script", "style"], current: "factcheck", running: ["factcheck", "safety"], failed: null, log: [], costUsd: 0, costs: [] },
    job: { cmd: "run", started: "" },
    stores: { posted: [], hookBankCount: 0, contentMap: [], lessons: [], hookBank: [] },
    rules: { hit: 3, flop: 0.5, verdictDay: 3 },
  } as unknown as AppState;
  const { st } = statusOf(S);
  assert.deepEqual([st.factcheck, st.safety, st.style, st.video], ["running", "running", "done", undefined]);
  const at = (id: string) => NODES.find((n) => n.id === id)!;
  assert.equal(at("safety").x, at("factcheck").x); // parallel steps share a column
  for (const from of ["factcheck", "safety", "style"]) assert.ok(EDGES.some((e) => e.a === from && e.b === "video"), `${from} → video`);
  assert.ok(!EDGES.some((e) => e.a === "factcheck" && e.b === "style"));
});
