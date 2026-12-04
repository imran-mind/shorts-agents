import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { applyRevision, majorFlags, mergeSources, run, type FactcheckDeps, type Rewrite } from "../src/agents/factcheck.ts";
import type { ask } from "../src/lib/llm.ts";
import type { Factcheck } from "../src/lib/schemas.ts";
import { cfg, createStore } from "../src/lib/store.ts";

type Flag = Factcheck["flags"][number];
const flag = (line: number, severity: "major" | "minor", fix = `fixed line ${line}`): Flag => ({
  line, claim: `claim ${line}`, problem: `problem ${line}.`, fix, severity,
});

/** 14 lines of 13 words (182 words), the last one a half sentence. */
const LINES = Array.from({ length: 14 }, (_, i) =>
  i === 13 ? "and that is exactly why one click turns into two orders when" : `line ${i} has a claim about [A P I|API] servers and their retries today.`,
);

test("majorFlags keeps major flags on real lines", () => {
  assert.deepEqual(majorFlags([flag(1, "major"), flag(2, "minor"), flag(99, "major"), flag(-1, "major")], 14).map((f) => f.line), [1]);
});

test("mergeSources keeps one source per URL", () => {
  const a = [{ url: "u1", supports: "x" }];
  assert.deepEqual(mergeSources(a, [{ url: "u1", supports: "y" }, { url: "u2", supports: "z" }, { url: "u2", supports: "w" }]).map((s) => s.url), ["u1", "u2"]);
});

test("applyRevision changes only flagged lines; reviser text first, else the checker's fix", () => {
  const next = applyRevision(["a", "b", "c", "d"], [flag(1, "major"), flag(2, "major")], [
    { line: 1, text: " revised b " },
    { line: 3, text: "the reviser must not touch this" },
  ]);
  assert.deepEqual(next, ["a", "revised b", "fixed line 2", "d"]);
});

// ---------- The step, with a fake Claude ----------

interface Fake {
  checks: Factcheck[];
  revisions?: { line: number; text: string }[][];
}

function setup(t: TestContext, fake: Fake, maxRewrites = 2) {
  const root = mkdtempSync(join(tmpdir(), "shorts-factcheck-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root);
  const config = { ...cfg(), script: { ...cfg().script, maxRewrites } };
  const calls: { kind: "check" | "revise"; text: string; tools?: string[] }[] = [];
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }, opts?: { tools?: string[] }) => {
    const kind = text.includes("Rewrite only the flagged lines") ? "revise" : "check";
    calls.push({ kind, text, tools: opts?.tools });
    const n = calls.filter((c) => c.kind === kind).length - 1;
    const data = kind === "check" ? fake.checks[n] ?? fake.checks.at(-1) : { lines: fake.revisions?.[n] ?? [] };
    return { data: schema.parse(data), usage: { usd: 0.05, ms: 1000 } };
  }) as typeof ask;
  const deps: FactcheckDeps = { store: { cfg: () => config }, ask: fakeAsk };
  const state = store.runState("2026-11-28");
  state.topic = { topic: "double orders" };
  state.script = { slug: "junior-vs-senior", title: "One Button", lines: [...LINES], hook: "h", hookType: "Story", words: 182 };
  return { state, deps, calls };
}

const PASS: Factcheck = { pass: true, flags: [], sources: [{ url: "https://docs.example/a", supports: "retries" }] };

test("a clean script passes with web tools on, and sources are saved", async (t) => {
  const s = setup(t, { checks: [PASS] });
  await run(s.state, s.deps);
  assert.deepEqual(s.calls.map((c) => [c.kind, c.tools]), [["check", ["WebSearch", "WebFetch"]]]);
  assert.match(s.calls[0]?.text ?? "", /^1: line 1 has a claim about API servers/m); // shown text, not markup
  const fc = s.state.factcheck as { pass: boolean; rounds: number; sources: unknown[] };
  assert.deepEqual([fc.pass, fc.rounds, fc.sources.length], [true, 1, 1]);
});

test("minor flags are logged and don't block", async (t) => {
  const s = setup(t, { checks: [{ pass: true, flags: [flag(4, "minor")], sources: [] }] });
  await run(s.state, s.deps);
  assert.equal(s.calls.length, 1);
  assert.match(s.state.log.at(-1) ?? "", /pass after 1 check\(s\), 0 line\(s\) rewritten.*minor: line 4 problem 4/);
});

test("a major flag rewrites only that line, keeps slug and title, then passes", async (t) => {
  const fixed = "line 3 has a softer, supported claim about [A P I|API] retries today.";
  const s = setup(t, {
    checks: [{ pass: false, flags: [flag(3, "major"), flag(5, "minor")], sources: [{ url: "u1", supports: "a" }] }, { ...PASS, sources: [{ url: "u1", supports: "a" }, { url: "u2", supports: "b" }] }],
    revisions: [[{ line: 3, text: fixed }, { line: 0, text: "sneaky change" }]],
  });
  await run(s.state, s.deps);

  assert.deepEqual(s.calls.map((c) => c.kind), ["check", "revise", "check"]);
  assert.match(s.calls[1]?.text ?? "", /- line 3: "claim 3" — problem 3\. Suggested: fixed line 3/);
  const script = s.state.script as { slug: string; title: string; lines: string[] };
  assert.equal(script.lines[3], fixed);
  assert.deepEqual(script.lines.filter((_, i) => i !== 3), LINES.filter((_, i) => i !== 3)); // line 0 untouched
  assert.deepEqual([script.slug, script.title], ["junior-vs-senior", "One Button"]);
  const fc = s.state.factcheck as { pass: boolean; rounds: number; sources: { url: string }[]; rewrites: Rewrite[] };
  assert.deepEqual([fc.pass, fc.rounds, fc.sources.map((x) => x.url)], [true, 2, ["u1", "u2"]]);
  assert.deepEqual(fc.rewrites.map((r) => [r.round, r.line, r.after]), [[1, 3, fixed]]);
  assert.equal(s.state.costUsd.toFixed(2), "0.15"); // 2 checks + 1 revision
});

test("a rewrite that breaks the script rules falls back to the checker's fix", async (t) => {
  const tooLong = Array.from({ length: 30 }, (_, i) => `w${i}`).join(" ");
  const s = setup(t, {
    checks: [{ pass: false, flags: [flag(2, "major", "line 2 keeps a short, true claim about servers.")], sources: [] }, PASS],
    revisions: [[{ line: 2, text: tooLong }]],
  });
  await run(s.state, s.deps);
  assert.equal((s.state.script as { lines: string[] }).lines[2], "line 2 keeps a short, true claim about servers.");
});

test("still major after maxRewrites: the step fails, and the result is saved", async (t) => {
  const s = setup(t, { checks: [{ pass: false, flags: [flag(1, "major")], sources: [] }], revisions: [[], []] }, 2);
  await assert.rejects(run(s.state, s.deps), /still finds 1 major problem\(s\) after 2 rewrites \(line 1: problem 1\.\)/);
  assert.deepEqual(s.calls.map((c) => c.kind), ["check", "revise", "check", "revise", "check"]);
  assert.equal((s.state.factcheck as { pass: boolean }).pass, false);
});

test("no script yet: a clear error", async (t) => {
  const s = setup(t, { checks: [PASS] });
  s.state.script = undefined;
  await assert.rejects(run(s.state, s.deps), /run `step script` first/);
});
