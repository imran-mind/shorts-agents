import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { run as hello } from "../src/agents/hello.ts";
import type { ask } from "../src/lib/llm.ts";
import { cfg, createStore } from "../src/lib/store.ts";
import { runPipeline } from "../src/pipeline.ts";

test("run with [hello] twice calls Claude once and saves output and cost", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-hello-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root);

  const prompts: string[] = [];
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }) => {
    prompts.push(text);
    return { data: schema.parse({ greeting: "Hi there", channelIdea: "Why GPS drifts" }), usage: { usd: 0.01, ms: 900 } };
  }) as typeof ask;
  const deps = { store, agents: new Map([["hello", (s: Parameters<typeof hello>[0]) => hello(s, { ask: fakeAsk })]]) };

  await runPipeline(["hello"], "2026-11-28", deps);
  await runPipeline(["hello"], "2026-11-28", deps);

  assert.equal(prompts.length, 1);
  assert.ok(prompts[0]?.includes(`Channel: ${cfg().channel} (${cfg().handle})`)); // the real prompt and profile
  assert.doesNotMatch(prompts[0] ?? "", /\{\{/);
  const saved = store.runState("2026-11-28");
  assert.deepEqual(saved.hello, { greeting: "Hi there", channelIdea: "Why GPS drifts" });
  assert.deepEqual([saved.done, saved.costUsd, saved.costs], [["hello"], 0.01, [{ step: "hello", usd: 0.01, ms: 900 }]]);
  assert.match(saved.log.at(-2) ?? "", /hello: "Hi there" \(\$0\.0100\)/);
  assert.match(saved.log.at(-1) ?? "", /cost: \$0\.01 over 1 Claude call/); // every run ends with a summary
});
