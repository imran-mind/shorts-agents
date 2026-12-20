// #22: the New Relic events: off without keys, only catalog attributes, one batch per flush, never breaking a run.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOG, eventsConfig, flushEvents, setEventSink, shape, trackEvent } from "../src/lib/events.ts";
import { completedEvent, costBreakdown, stageCost, stageEvent } from "../src/lib/pipelineEvents.ts";

const ON = { NEW_RELIC_ACCOUNT_ID: "1234567", NEW_RELIC_LICENSE_KEY: "fake-license-key-for-tests", NODE_ENV: "production" };

test("eventsConfig: off without an account and key, on with them; https only", () => {
  assert.equal(eventsConfig({}), null);
  assert.equal(eventsConfig({ NEW_RELIC_ACCOUNT_ID: "abc", NEW_RELIC_LICENSE_KEY: "k" }), null);
  assert.equal(eventsConfig({ ...ON, NEW_RELIC_ENABLED: "false" }), null);
  const c = eventsConfig(ON)!;
  assert.equal(c.url, "https://insights-collector.newrelic.com/v1/accounts/1234567/events");
  assert.equal(c.env, "prod");
  assert.equal(eventsConfig({ ...ON, NEW_RELIC_EVENTS_URL: "http://evil" }), null);
  assert.equal(eventsConfig({ ...ON, NEW_RELIC_EVENTS_URL: "https://insights-collector.eu01.nr-data.net/v1/accounts/1234567/events" })!.url.includes("eu01"), true);
});

test("shape: only the catalog's attributes; strings cut; no nulls", () => {
  const e = shape("VideoStageCompleted", { runId: "2026-12-10", stage: "script", status: "ok", email: "amy@example.com", prompt: "secret text", costUsd: Number.NaN } as never, { env: "prod", service: "gosocial", userId: "u-1" }, 5);
  assert.deepEqual(e, { eventType: "VideoStageCompleted", timestamp: 5, env: "prod", service: "gosocial", userId: "u-1", runId: "2026-12-10", stage: "script", status: "ok" });
  assert.equal((shape("VideoGenerationFailed", { error: "x".repeat(1000) }, { env: "dev", service: "s" }).error as string).length, 256);
  // The catalog never names a field that would carry PII or user content.
  const names = new Set<string>(Object.values(CATALOG).flat());
  for (const bad of ["email", "prompt", "script", "lines", "text", "title", "name", "phone", "token", "key", "angle", "topic"]) assert.equal(names.has(bad), false, bad);
});

test("trackEvent + flushEvents: one JSON batch with the key header; nothing when off; a failure never throws", async () => {
  const sent: { url: string; init: RequestInit }[] = [];
  setEventSink(ON, (async (url: string, init: RequestInit) => (sent.push({ url, init }), new Response("{}", { status: 200 }))) as typeof fetch);
  trackEvent("LlmCall", { provider: "claude", model: "haiku", ok: true, costUsd: 0.01, userId: "owner" });
  trackEvent("SignupCompleted", { userId: "u-2" });
  await flushEvents();
  assert.equal(sent.length, 1);
  assert.equal((sent[0]!.init.headers as Record<string, string>)["Api-Key"], ON.NEW_RELIC_LICENSE_KEY);
  const batch = JSON.parse(String(sent[0]!.init.body)) as { eventType: string; userId: string }[];
  assert.deepEqual(batch.map((b) => [b.eventType, b.userId]), [["LlmCall", "owner"], ["SignupCompleted", "u-2"]]);
  await flushEvents(); // nothing buffered: no request
  assert.equal(sent.length, 1);

  setEventSink(ON, (async () => {
    throw new Error("network down");
  }) as typeof fetch);
  trackEvent("SignupCompleted", { userId: "u-3" });
  await flushEvents(); // logs once, doesn't throw

  setEventSink({});
  trackEvent("SignupCompleted", { userId: "u-4" });
  await flushEvents();
});

test("pipeline events: a stage's cost and AI, the breakdown, and Completed only once", async () => {
  const run = {
    date: "2026-12-10",
    done: ["research", "script", "factcheck", "video", "framecheck", "cover"],
    costs: [
      { step: "research", usd: 0.02, ms: 1 },
      { step: "script", usd: 0.004, ms: 1, provider: "gemini", model: "gemini-3.5-flash-lite" },
      { step: "factcheck", usd: 0.05, ms: 1, model: "haiku", fallback: true },
      { step: "video", usd: 0.74, ms: 1, model: "sonnet" },
      { step: "cover", usd: 0.01, ms: 1 },
    ],
    costUsd: 0.824,
    timing: { research: { ms: 1000 }, video: { ms: 60_000 } },
    template: { id: "classic-explainer" },
  } as Parameters<typeof completedEvent>[0];
  assert.deepEqual(stageCost(run, "factcheck", 0), { costUsd: 0.05, provider: "claude", model: "haiku", fallback: true });
  assert.deepEqual(stageCost(run, "script", 2), { costUsd: 0, provider: undefined, model: undefined, fallback: false });
  const b = costBreakdown(run);
  assert.deepEqual([b.totalUsd, b.videoUsd, b.otherUsd, b.calls], [0.824, 0.74, 0.01, 5]);

  const sent: string[] = [];
  setEventSink(ON, (async (_u: string, init: RequestInit) => (sent.push(String(init.body)), new Response("{}"))) as typeof fetch);
  stageEvent(run, "video", "failed", 10, 0, "render crashed\nat stack");
  assert.equal(completedEvent(run), true);
  assert.equal(completedEvent(run), false); // once
  await flushEvents();
  const types = (JSON.parse(sent[0]!) as { eventType: string; durationMs?: number }[]).map((e) => e.eventType);
  assert.deepEqual(types.filter((t) => t !== "StepTimed"), ["VideoStageCompleted", "VideoGenerationFailed", "VideoGenerationCompleted", "VideoCostRecorded"]);
  // E41 S41.1: StepTimed for the stage, each of its AI calls, and the total per video (last).
  const timedSteps = (JSON.parse(sent[0]!) as { eventType: string; step?: string; subStep?: string }[]).filter((e) => e.eventType === "StepTimed");
  assert.equal(timedSteps[0]!.step, "video");
  assert.equal(timedSteps.at(-1)!.step, "total");
  setEventSink({});
});
