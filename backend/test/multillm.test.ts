// E23 (issue #20): one AI per video, retries on rate limits and outages, the fallback chain, and the model on each cost.
import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { ask, ClaudeError, isTransient, pinWriter, setRetryWaits, writerChain } from "../src/lib/llm.ts";
import { features, loadFeatures, modelLabel, openFeatures, setFeatures } from "../src/lib/features.ts";
import { parseRunArgs, parseWriter } from "../src/lib/args.ts";
import { stepCosts } from "../src/api/drafts.ts";
import { writerOf } from "../src/pipeline.ts";
import { setLive } from "../src/lib/live.ts";

const liveLines: string[] = [];
setLive((l) => void liveLines.push(l));

const answer = z.object({ title: z.string() });
const ENV = { OPENAI_API_KEY: "sk-test-abcdefghijklmnopqrstuvwxyz", GEMINI_API_KEY: "AIza-test", SHORTS_OWN_KEYS: "1" };
const LLM = { provider: "openai" as const, openaiModel: "gpt-6-luna", geminiModel: "gemini-3.5-flash-lite" };

const openaiOk = (text: string) => ({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text }] }], usage: { input_tokens: 1000, output_tokens: 100 } });
const geminiOk = (text: string) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100 } });

/** A fake network: each call takes the next [status, body]; keeps the URLs it was asked. */
function fakeNet(replies: [number, unknown][]) {
  const urls: string[] = [];
  const fetch = (async (url: string) => {
    urls.push(url);
    const [status, body] = replies[urls.length - 1] ?? replies.at(-1)!;
    return Response.json(body, { status });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, urls };
}

function withChain(t: { after(fn: () => void): void }, fallback: ("claude" | "openai" | "gemini")[]) {
  const before = features();
  const f = openFeatures();
  f.ai.writer.fallback = fallback;
  setFeatures(f);
  t.after(() => {
    setFeatures(before);
    setRetryWaits([]);
  });
}

test("isTransient: rate limits, overload, 5xx and network drops are; bad keys and bad answers aren't", () => {
  for (const [status, msg] of [[429, ""], [500, ""], [503, ""], [408, ""], [undefined, "fetch failed"], [undefined, "Claude reported an error: API Error: 529 overloaded"], [undefined, "ECONNRESET"]] as const)
    assert.equal(isTransient(status, msg), true, `${status} ${msg}`);
  for (const [status, msg] of [[401, "check the OpenAI API key"], [400, "bad request"], [undefined, "Usage limit reached"], [undefined, "doesn't match the schema"]] as const)
    assert.equal(isTransient(status, msg), false, `${status} ${msg}`);
});

test("retries: a 429 is tried again after a wait; the cost of every try is counted and the model recorded", async (t) => {
  withChain(t, []);
  setRetryWaits([0, 0]);
  const net = fakeNet([[429, { error: { message: "Rate limit" } }], [200, openaiOk('{"title":"ok"}')]]);
  const r = await ask("x", answer, { env: ENV, llm: LLM, fetch: net.fetch });
  assert.deepEqual(r.data, { title: "ok" });
  assert.equal(net.urls.length, 2);
  assert.equal(r.usage.model, "gpt-6-luna");
  assert.equal(r.usage.fallback, undefined);
});

test("retries: a bad key fails at once (no retry, no fallback)", async (t) => {
  withChain(t, ["gemini"]);
  setRetryWaits([0, 0]);
  const net = fakeNet([[401, { error: { message: "Incorrect API key" } }]]);
  const e = await ask("x", answer, { env: ENV, llm: LLM, fetch: net.fetch }).catch((e: unknown) => e);
  assert.ok(e instanceof ClaudeError);
  assert.match(e.message, /check the OpenAI API key/);
  assert.equal(net.urls.length, 1);
});

test("fallback: when OpenAI keeps failing, Gemini answers; the result says so", async (t) => {
  withChain(t, ["claude", "gemini"]); // Claude has no key here (own keys), so it's skipped
  setRetryWaits([0]);
  const net = fakeNet([[503, { error: { message: "overloaded" } }], [503, { error: { message: "overloaded" } }], [200, geminiOk('{"title":"from gemini"}')]]);
  const r = await ask("x", answer, { env: ENV, llm: LLM, fetch: net.fetch });
  assert.deepEqual(r.data, { title: "from gemini" });
  assert.equal(net.urls.length, 3);
  assert.match(net.urls[2]!, /generativelanguage.*gemini-3\.5-flash-lite/);
  assert.deepEqual([r.usage.provider, r.usage.model, r.usage.fallback], ["gemini", "gemini-3.5-flash-lite", true]);
  assert.ok(liveLines.some((l) => /↪ OpenAI failed .*trying Gemini/.test(l)), "Live logs say who took over");
});

test("fallback: every AI failing ends in one clear error; fallback: false asks only the chosen one", async (t) => {
  withChain(t, ["gemini"]);
  const net = fakeNet([[500, { error: { message: "boom" } }]]);
  const e = await ask("x", answer, { env: ENV, llm: LLM, fetch: net.fetch }).catch((e: unknown) => e);
  assert.ok(e instanceof ClaudeError && /Gemini said: boom/.test(e.message));
  assert.equal(net.urls.length, 2);
  const one = fakeNet([[500, { error: { message: "boom" } }]]);
  await ask("x", answer, { env: ENV, llm: LLM, fetch: one.fetch, fallback: false }).catch(() => {});
  assert.equal(one.urls.length, 1);
});

test("writerChain: the chosen AI first, then the config's order, skipping itself, keyless and turned-off ones", (t) => {
  withChain(t, ["claude", "openai", "gemini"]);
  const first = { provider: "openai", model: "gpt-6-luna" };
  assert.deepEqual(writerChain(first, ENV).map((w) => w.provider), ["openai", "gemini"]);
  assert.deepEqual(writerChain(first, { ...ENV, ANTHROPIC_API_KEY: "sk-ant-x" }).map((w) => w.provider), ["openai", "claude", "gemini"]);
  const f = features();
  f.ai.writer.providers.gemini!.enabled = false;
  assert.deepEqual(writerChain(first, ENV).map((w) => w.provider), ["openai"]);
});

test("the site's real config: a fallback list of known providers", () => {
  const f = loadFeatures();
  assert.ok(f.ai.writer.fallback.length > 0);
  assert.deepEqual(openFeatures(f).ai.writer.fallback, []); // the unit tests ask one AI unless they set a chain
});

test("pinWriter: a video's own AI wins over the profile's", async (t) => {
  withChain(t, []);
  t.after(() => pinWriter(undefined));
  pinWriter({ provider: "gemini", model: "gemini-3.5-flash-lite" });
  const net = fakeNet([[200, geminiOk('{"title":"pinned"}')]]);
  const r = await ask("x", answer, { env: ENV, llm: LLM, fetch: net.fetch });
  assert.equal(r.data.title, "pinned");
  assert.match(net.urls[0]!, /gemini/);
});

test("--writer provider:model, and the run's pinned writer", () => {
  assert.deepEqual(parseWriter("gemini:gemini-3.5-flash-lite"), { provider: "gemini", model: "gemini-3.5-flash-lite" });
  assert.equal(parseWriter("mistral:large"), undefined);
  assert.equal(parseWriter("claude"), undefined);
  assert.deepEqual(parseRunArgs(["--new", "--writer", "claude:sonnet"]), { fresh: true, writer: { provider: "claude", model: "sonnet" } });
  assert.throws(() => parseRunArgs(["--writer", "nope"]), /--writer <provider>:<model>/);
  assert.deepEqual(writerOf({ writer: { provider: "openai", model: "gpt-6-luna" } }), { provider: "openai", model: "gpt-6-luna" });
  assert.equal(writerOf({ writer: { provider: "x", model: "y" } }), undefined);
  assert.equal(writerOf({}), undefined);
});

test("stepCosts: by step in order, the models by name, fallbacks marked; older runs have no model", () => {
  const rows = stepCosts([
    { step: "research", usd: 0.01, ms: 1, model: "haiku" },
    { step: "script", usd: 0.02, ms: 1, provider: "openai", model: "gpt-6-luna" },
    { step: "research", usd: 0.005, ms: 1, model: "haiku" },
    { step: "factcheck", usd: 0.03, ms: 1, provider: "gemini", model: "gemini-3.5-flash-lite", fallback: true },
    { step: "cover", usd: 0.001, ms: 1 },
  ]);
  assert.deepEqual(rows, [
    { step: "research", usd: 0.015, model: "Haiku 5.5", fallback: false },
    { step: "script", usd: 0.02, model: "GPT-6 Luna", fallback: false },
    { step: "factcheck", usd: 0.03, model: "Gemini 3.5 Flash-Lite", fallback: true },
    { step: "cover", usd: 0.001, model: null, fallback: false },
  ]);
  assert.equal(modelLabel("gemini", "gemini-3.5-flash-lite", true), "Gemini · Gemini 3.5 Flash-Lite");
  assert.equal(modelLabel("openai", "gpt-old"), "gpt-old");
});
