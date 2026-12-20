import { test } from "node:test";
import assert from "node:assert/strict";
import { formatReport, timed, timingsReport } from "../src/lib/timings.ts";
import { claudeTokens } from "../src/lib/llm.ts";

const ORDER = ["research", "script", "factcheck", "safety", "video", "framecheck", "cover"];
const run = (date: string, f: number, s: number, voice: number, plan: number) => ({
  date,
  timing: { research: { ms: 1000 }, script: { ms: 2000 }, factcheck: { ms: f }, safety: { ms: s }, video: { ms: voice + plan } },
  subTiming: { "video.voice": { ms: voice, n: 1 }, "video.plan": { ms: plan, n: 1 } },
  costs: [
    { step: "factcheck", ms: f, label: "fact-checking", tokens: 1000, cached: 250 },
    { step: "script", ms: 1500, label: "writing the script" },
  ],
});

test("timingsReport: medians, p90, steps in pipeline order, the critical path", () => {
  const r = timingsReport([run("2026-12-01", 5000, 1000, 3000, 2000), run("2026-12-02", 7000, 1000, 1000, 4000), { date: "2026-12-03", timing: {} }], ORDER);
  assert.equal(r.runs, 2);
  assert.equal(r.totalMedianMs, 1000 + 2000 + 5000 + 5000); // the lower median (nearest rank); safety runs beside the fact check
  const names = r.rows.map((x) => x.name);
  assert.ok(names.indexOf("research") < names.indexOf("script") && names.indexOf("script") < names.indexOf("video"));
  const row = (n: string) => r.rows.find((x) => x.name === n)!;
  assert.equal(row("factcheck").medianMs, 5000);
  assert.equal(row("factcheck").p90Ms, 7000);
  assert.equal(row("factcheck").critical, true);
  assert.equal(row("safety").critical, false); // runs beside the longer fact check
  assert.equal(row("factcheck · fact-checking").cacheHitPct, 25);
  assert.equal(row("factcheck · fact-checking").calls, 1);
  assert.equal(row("video.voice").critical, row("video.voice").medianMs > row("video.plan").medianMs);
  assert.match(formatReport(r), /Last 2 video\(s\)/);
});

test("timingsReport: only the newest N runs; nothing timed → a hint", () => {
  const runs = ["2026-12-01", "2026-12-02", "2026-12-02-2"].map((d) => run(d, 1000, 1000, 1000, 1000));
  assert.equal(timingsReport(runs, ORDER, 2).runs, 2);
  assert.match(formatReport(timingsReport([], ORDER)), /No timed runs yet/);
});

test("timed: adds up a sub-step's time and count, also when it throws", async () => {
  const r: { date: string; subTiming?: unknown } = { date: "2026-12-01" };
  assert.equal(await timed(r, "video.voice", () => 7), 7);
  await assert.rejects(timed(r, "video.voice", async () => { throw new Error("x"); }));
  assert.deepEqual((r.subTiming as Record<string, { n: number }>)["video.voice"]!.n, 2);
});

test("claudeTokens: fresh + cache writes + cache reads, and the cached part", () => {
  assert.deepEqual(claudeTokens({ input_tokens: 10, cache_creation_input_tokens: 90, cache_read_input_tokens: 900 }), { tokens: 1000, cached: 900 });
  assert.deepEqual(claudeTokens(undefined), {});
});
