import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { costReport, lastWeek, overLimit, perStep, runSummary, spentOn } from "../src/lib/costs.ts";
import { debugLine } from "../src/lib/llm.ts";
import { runPipeline, type Agent } from "../src/pipeline.ts";
import { createStore, ROOT } from "../src/lib/store.ts";

const r = (date: string, costs: [string, number, number][]) => ({ date, costUsd: costs.reduce((s, c) => s + c[1], 0), costs: costs.map(([step, usd, ms]) => ({ step, usd, ms })) });
const runs = [
  r("2026-11-26", [["script", 0.1, 10_000]]), // 8 days before: outside the week
  r("2026-11-28", [["script", 0.3, 20_000], ["video", 1, 120_000]]),
  r("2026-12-04", [["script", 0.2, 30_000]]),
  r("2026-12-04-2", [["research", 0.05, 4_000], ["video", 2, 240_000]]),
];

test("spend today (all of today's runs) and over the last 7 days", () => {
  assert.equal(spentOn(runs, "2026-12-04").toFixed(2), "2.25");
  assert.equal(lastWeek(runs, "2026-12-04").toFixed(2), "3.55");
});

test("per-step averages per run, most expensive first", () => {
  assert.deepEqual(perStep(runs).map((s) => [s.step, s.avgUsd.toFixed(2), s.avgSec, s.runs]), [
    ["video", "1.50", 180, 2],
    ["script", "0.20", 20, 3],
    ["research", "0.05", 4, 1],
  ]);
  assert.match(costReport(runs, "2026-12-04")[0] ?? "", /today \$2\.25 \| last 7 days \$3\.55 \| all runs \$3\.65/);
  assert.match(costReport(runs, "2026-12-04")[1] ?? "", /video \$1\.50 180s \| script \$0\.20 20s/);
});

test("one-line run summary", () => {
  assert.equal(runSummary(runs[3]!), "cost: $2.05 over 2 Claude calls, 244s (video $2.00, research $0.05)");
  assert.equal(runSummary(r("x", [])), "cost: $0.00 over 0 Claude calls, 0s");
});

test("daily limit", () => {
  assert.equal(overLimit(runs, "2026-12-04", undefined), null);
  assert.equal(overLimit(runs, "2026-12-04", 5), null);
  assert.match(overLimit(runs, "2026-12-04", 2) ?? "", /\$2\.25 reached limits\.dailyUsd \$2\.00/);
});

test("AGENT_DEBUG line names the call kind, model, cost and time", () => {
  assert.equal(debugLine(["-p", "--json-schema", "{}", "--model", "sonnet"], { usd: 0.0123, ms: 4567 }), "[claude] ask sonnet: $0.0123 in 4.6s");
  assert.equal(debugLine(["-p", "--allowedTools", "Read"], { usd: 1, ms: 1000 }), "[claude] work default: $1.0000 in 1.0s");
});

test("pipeline: stops before video when the daily limit is reached, notifies, and ends runs with a summary", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-cost-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  const store = createStore(root, () => new Date("2026-12-04T05:00:00Z"));
  const cfg = store.cfg();
  const limited = { ...store, cfg: () => ({ ...cfg, limits: { dailyUsd: 0.5 } }) };
  const sent: string[] = [];
  const ran: string[] = [];
  const agents = new Map<string, Agent>([
    ["script", async (run) => {
      ran.push("script");
      run.addCost(0.6, 1000, "script");
    }],
    ["video", async () => void ran.push("video")],
  ]);
  const run = await runPipeline(["script", "video"], "2026-12-04", { store: limited, agents, notify: async (m) => void sent.push(m) });
  assert.deepEqual(ran, ["script"]);
  assert.deepEqual(run.done, ["script"]);
  assert.equal(run.failed, null);
  assert.match(sent[0] ?? "", /paused before the video: today's Claude spend \$0\.60 reached limits\.dailyUsd \$0\.50/);

  // No limit: the run finishes and the last log line is the cost summary.
  const free = await runPipeline(["script", "video"], "2026-12-04", { store, agents });
  assert.deepEqual(ran, ["script", "video"]);
  assert.match(free.log.at(-1) ?? "", /cost: \$0\.60 over 1 Claude call, 1s \(script \$0\.60\)/);
});
