// E28 (issue #26): monetization-safe content: similarity, the verdict, disclosure, review, channel health.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { aiUseOf, pastVideos, run as safetyStep, startEarlySafety, type SafetyDeps } from "../src/agents/safety.ts";
import { reviewOf, run as reviewStep } from "../src/agents/review.ts";
import type { ask } from "../src/lib/llm.ts";
import {
  DISCLAIMER, channelHealth, disclosureFor, disclosureLine, disclosureOfRun, editedPct, rescore, safetyOf, safetyView, scriptSimilarity,
  similarityTo, titlePattern, type Classification, type SafetyInput,
} from "../src/lib/safety.ts";
import { cfg, createStore } from "../src/lib/store.ts";

const A = ["Why does your phone get slow over time?", "Apps grow heavier with every update.", "Storage fills with cache files.", "So clear caches and update less often."];
const B = ["How do volcanoes form under the ocean?", "Plates pull apart and magma rises.", "The water cools it into new rock.", "So the sea floor is always being rebuilt."];

test("scriptSimilarity: a copy is 100, an unrelated script near 0", () => {
  assert.equal(scriptSimilarity(A, A), 100);
  assert.ok(scriptSimilarity(A, B) < 10);
  assert.equal(scriptSimilarity([], A), 0);
  // Scene markup is compared by what's shown.
  assert.equal(scriptSimilarity(["[A P I|API] servers retry every failed call today"], ["API servers retry every failed call today"]), 100);
});

test("titlePattern and similarityTo: closest video, title pattern bump, repeats", () => {
  assert.equal(titlePattern("Why 5 things break"), "why things");
  const past = [
    { runId: "r1", title: "Why does DNS fail?", lines: B, hookType: "Question", music: "m1", style: "neon" },
    { runId: "r2", title: "Why your phone slows", lines: A, hookType: "Question", music: "m2", style: "neon" },
    { runId: "r3", title: "Cats", lines: ["Cats sleep a lot every day.", "They save energy for hunting."], hookType: "Question", music: null, style: "neon" },
  ];
  const s = similarityTo({ title: "Why your laptop slows", lines: A, hookType: "Question", music: "m2", style: "neon" }, past);
  assert.equal(s.closest?.runId, "r2");
  assert.equal(s.score, 100);
  assert.equal(s.similarCount, 1);
  assert.equal(s.repeats.length, 3);
  const fresh = similarityTo({ title: "Volcano facts", lines: ["Lava is hot rock that flows out."], hookType: "Story" }, past);
  assert.ok(fresh.score < 60);
  assert.deepEqual(fresh.repeats, []);
});

const none: Classification = { sensitive: "none", givesAdvice: false, distressing: false, clickbait: false, notes: [] };
const base: SafetyInput = {
  similarity: { score: 10, closest: null, similarCount: 0, repeats: [] },
  angle: true, reviewed: true, editedPct: 20, classification: none,
  disclosure: { required: true, reasons: ["AI voice"] }, aiPersona: true,
};

test("safetyOf: safe, review (2 warnings), high (any risk)", () => {
  assert.equal(safetyOf(base).verdict, "safe");
  assert.equal(safetyOf({ ...base, angle: false }).verdict, "safe"); // one warning
  assert.equal(safetyOf({ ...base, angle: false, reviewed: false }).verdict, "safe"); // #92: no script review is no warning
  assert.equal(safetyOf({ ...base, angle: false, classification: { ...none, clickbait: true } }).verdict, "review");
  assert.equal(safetyOf({ ...base, similarity: { ...base.similarity, score: 85, closest: { runId: "r", title: "T", score: 85 } } }).verdict, "high");
  const advice = safetyOf({ ...base, classification: { ...none, sensitive: "financial", givesAdvice: true } });
  assert.equal(advice.verdict, "high");
  assert.match(advice.factors.find((f) => f.id === "sensitive")!.text, /AI voice gives money advice/);
  const edu = safetyOf({ ...base, classification: { ...none, sensitive: "medical" } });
  assert.equal(edu.factors.find((f) => f.id === "sensitive")!.level, "warn");
  assert.equal(safetyOf({ ...base, classification: { ...none, distressing: true, notes: ["tone it down"] } }).factors.find((f) => f.id === "distressing")!.fix, "tone it down");
  // Every warning and risk has a fix.
  const all = safetyOf({ ...base, angle: false, reviewed: false, classification: { ...none, clickbait: true, sensitive: "legal" } }).factors;
  for (const f of all) if (f.level !== "ok") assert.ok(f.fix, f.id);
});

test("disclosure: any AI voice is disclosed; older runs default to disclosed", () => {
  const synth = disclosureFor({ voice: "synthetic", voiceEngine: "kokoro", visuals: "animated", music: "library", script: "ai-assisted" });
  assert.equal(synth.required, true);
  assert.match(synth.reasons[0]!, /AI voice \(kokoro\)/);
  assert.equal(disclosureFor({ voice: "cloned", voiceEngine: "fish", visuals: "realistic", music: "library", script: "ai-assisted" }).reasons.length, 2);
  assert.equal(disclosureOfRun({}).required, true);
  assert.equal(disclosureOfRun({ safety: { disclosure: { required: false, reasons: [] } } }).required, false);
  assert.match(disclosureLine({ required: true, reasons: ["x"] }), /select "Yes" \(x\)/);
  assert.match(DISCLAIMER, /not professional advice/);
});

test("editedPct and rescore after a review", () => {
  assert.equal(editedPct(["a", "b", "c", "d"], ["a", "B", "c", "d"]), 25);
  assert.equal(editedPct(["a"], ["a", "b"]), 50);
  assert.equal(editedPct([], []), 0);
  const saved = { ...safetyOf({ ...base, angle: false, reviewed: false, classification: { ...none, clickbait: true } }), similarity: base.similarity, classification: { ...none, clickbait: true }, disclosure: base.disclosure, ai: aiUseOf(cfg()), at: "x" };
  assert.equal(saved.verdict, "review");
  const after = rescore(saved, { angle: true, reviewed: true, editedPct: 0 });
  assert.equal(after.verdict, "safe");
  assert.equal(after.ai, saved.ai);
  assert.equal(safetyView({ safety: after })?.verdict, "safe");
  assert.equal(safetyView({}), null);
  assert.equal("classification" in (safetyView({ safety: after }) ?? {}), false);
});

test("channelHealth: frequency, similarity, human input, warnings", () => {
  const now = new Date("2026-12-10T00:00:00Z");
  const day = (d: number) => new Date(now.getTime() - d * 86_400_000);
  const view = (verdict: "safe" | "review" | "high", score: number) => ({ verdict, factors: [{ id: "originality" as const, level: verdict === "safe" ? ("ok" as const) : ("warn" as const), text: "Similar", fix: "x" }], similarity: { score, closest: null, similarCount: 0, repeats: [] }, disclosure: base.disclosure, at: "" });
  const runs = [
    ...Array.from({ length: 100 }, (_, i) => ({ startedAt: day(i % 25), safety: view("review", 70), angle: false, reviewed: false })),
    { startedAt: day(40), safety: view("safe", 0), angle: true, reviewed: true }, // too old
  ];
  const h = channelHealth(runs, now, 30, 4);
  assert.equal(h.videos, 100);
  assert.equal(h.avgSimilarity, 70);
  assert.equal(h.humanInputPct, 0);
  assert.ok(h.warnings.some((w) => /Posting many similar videos daily can risk monetization/.test(w)));
  assert.equal(channelHealth([], now).avgSimilarity, null);
});

// ---------- The steps ----------

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shorts-safety-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root);
  const old = store.runState("2026-12-01");
  old.script = { slug: "phone", title: "Why your phone slows", lines: A, hook: "h", hookType: "Question", words: 30 };
  old.save();
  const asks: string[] = [];
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }) => {
    asks.push(text);
    return { data: schema.parse({ ...none, sensitive: "financial" }), usage: { usd: 0.001, ms: 10 } };
  }) as typeof ask;
  const deps: SafetyDeps = { store: { cfg, allRuns: () => store.allRuns(), runState: (id?: string) => store.runState(id) }, ask: fakeAsk };
  return { store, deps, asks };
}

test("pastVideos: other runs with a script, oldest first", (t) => {
  const s = setup(t);
  const runs = s.store.allRuns().map((id) => s.store.runState(id));
  assert.deepEqual(pastVideos(runs, "x").map((p) => p.runId), ["2026-12-01"]);
  assert.deepEqual(pastVideos(runs, "2026-12-01"), []);
});

test("the safety step saves the verdict, similarity and disclosure", async (t) => {
  const s = setup(t);
  const state = s.store.runState("2026-12-02");
  state.script = { slug: "phone2", title: "Why your laptop slows", lines: A, hook: "h", hookType: "Question", words: 30 };
  state.angle = "my own laptop died last week";
  await safetyStep(state, s.deps);
  const saved = state.safety as { verdict: string; similarity: { score: number }; disclosure: { required: boolean }; classification: Classification };
  assert.equal(s.asks.length, 1);
  assert.equal(saved.verdict, "high"); // a copy of an earlier video
  assert.equal(saved.similarity.score, 100);
  assert.equal(saved.disclosure.required, true);
  assert.equal(saved.classification.sensitive, "financial");
  assert.match(state.log.at(-1) ?? "", /safety: High risk \(similarity 100\/100, financial topic; disclosure on\)/);
});

test("the review step (#92): never pauses; a run still waiting goes on", async (t) => {
  const s = setup(t);
  const state = s.store.runState("2026-12-03");
  await reviewStep(state);
  assert.match(state.log.at(-1) ?? "", /review: skipped/);
  state.reviewScript = true;
  await reviewStep(state); // no stop even when an older setting asked for one
  state.review = { status: "waiting", at: "x", editedPct: 0 };
  await reviewStep(state);
  assert.notEqual(reviewOf(state)?.status, "waiting");
  state.review = { status: "approved", at: "x", editedPct: 30 };
  await reviewStep(state);
  assert.match(state.log.at(-1) ?? "", /approved by you \(30% changed\)/);
});

test("safety (S41.2): the classification started beside the fact check is used when the words didn't change", async (t) => {
  const s = setup(t);
  const state = s.store.runState("2026-12-03");
  state.script = { slug: "phone3", title: "Why your laptop slows", lines: A, hook: "h", hookType: "Question", words: 30 };
  startEarlySafety(state, s.deps);
  await safetyStep(state, s.deps);
  assert.equal(s.asks.length, 1); // asked once, early
  assert.deepEqual(state.costs.map((c) => c.step), ["safety"]);
  // The fact check rewrote a line: classified again.
  startEarlySafety(state, s.deps);
  state.script = { ...(state.script as object), lines: [...A.slice(0, 3), "So restart it once a week."] };
  await safetyStep(state, s.deps);
  assert.equal(s.asks.length, 3);
  assert.equal(state.costs.length, 3); // the unused early call is still paid for
});
