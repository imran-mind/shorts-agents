// E16: the text steps on OpenAI, own keys only, and spend by AI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { ask, ClaudeError, needKey, work } from "../src/lib/llm.ts";
import { openaiBody, openaiCost, OPENAI_URL } from "../src/lib/openai.ts";
import { checkSecret } from "../src/lib/secrets.ts";
import { applySettings, settingsInputSchema } from "../src/lib/settings.ts";
import { createStore } from "../src/lib/store.ts";
import { spendThisMonth } from "../src/api/state.ts";

const answer = z.object({ title: z.string(), score: z.number() });
const LLM = { provider: "openai" as const, openaiModel: "gpt-5.4-mini" };
const ENV = { OPENAI_API_KEY: "sk-test-abcdefghijklmnopqrstuvwxyz", SHORTS_OWN_KEYS: "1" };

/** A fake OpenAI: answers each call with the next body, and keeps the requests. */
function fakeOpenAI(bodies: unknown[], status = 200) {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    return Response.json(bodies[calls.length - 1] ?? bodies.at(-1), { status });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}
const reply = (text: string, usage = { input_tokens: 1_000_000, output_tokens: 100_000 }, extra: unknown[] = []) => ({
  status: "completed",
  output: [...extra, { type: "message", content: [{ type: "output_text", text }] }],
  usage,
});

test("key formats: Claude starts sk-ant-, OpenAI starts sk- (and isn't a Claude key)", () => {
  assert.equal(checkSecret("ANTHROPIC_API_KEY", "sk-ant-api03-abcdefghijklmnopqrstuvwxyz"), null);
  assert.match(checkSecret("ANTHROPIC_API_KEY", "sk-proj-abcdefghijklmnopqrstuvwxyz") ?? "", /sk-ant-/);
  assert.equal(checkSecret("OPENAI_API_KEY", "sk-proj-abcdefghijklmnopqrstuvwxyz"), null);
  assert.match(checkSecret("OPENAI_API_KEY", "sk-ant-api03-abcdefghijklmnopqrstuvwxyz") ?? "", /OpenAI/);
  assert.match(checkSecret("OPENAI_API_KEY", "nope") ?? "", /sk-/);
});

test("needKey: users need their own key; the owner's Claude may be the machine's login", () => {
  assert.equal(needKey({}, "claude"), null); // the owner
  assert.match(needKey({ SHORTS_OWN_KEYS: "1" }, "claude") ?? "", /Add your Claude API key in Profile → Connections/);
  assert.equal(needKey({ SHORTS_OWN_KEYS: "1", ANTHROPIC_API_KEY: "sk-ant-x" }, "claude"), null);
  assert.match(needKey({}, "openai") ?? "", /OpenAI API key/);
  assert.equal(needKey({ OPENAI_API_KEY: "sk-x" }, "openai"), null);
});

test("ask() on OpenAI: the Responses API with the step's JSON schema, the key, and the cost from tokens", async () => {
  const ai = fakeOpenAI([reply('{"title":"JWT trap","score":7}')]);
  const r = await ask("Write it", answer, { env: ENV, llm: LLM, fetch: ai.fetch, system: "Be brief", label: "writing" });
  assert.deepEqual(r.data, { title: "JWT trap", score: 7 });
  assert.equal(r.usage.provider, "openai");
  assert.equal(r.usage.usd, 0.75 + 0.45); // 1M in × $0.75 + 0.1M out × $4.50
  const [call] = ai.calls;
  assert.equal(call!.url, OPENAI_URL);
  assert.equal(call!.headers.authorization, `Bearer ${ENV.OPENAI_API_KEY}`);
  assert.deepEqual([call!.body.model, call!.body.instructions, call!.body.input, call!.body.store], ["gpt-5.4-mini", "Be brief", "Write it", false]);
  const format = (call!.body.text as { format: { type: string; schema: { properties: object } } }).format;
  assert.equal(format.type, "json_schema");
  assert.deepEqual(Object.keys(format.schema.properties), ["title", "score"]);
  assert.equal(call!.body.tools, undefined); // no web unless the step asks
});

test("ask() on OpenAI: web search when the step lists WebSearch; searches are costed", async () => {
  const ai = fakeOpenAI([reply('{"title":"x","score":1}', { input_tokens: 0, output_tokens: 0 }, [{ type: "web_search_call" }, { type: "web_search_call" }])]);
  const r = await ask("Check", answer, { env: ENV, llm: LLM, fetch: ai.fetch, tools: ["WebSearch", "WebFetch"] });
  assert.deepEqual(ai.calls[0]!.body.tools, [{ type: "web_search" }]);
  assert.equal(r.usage.usd, 0.02);
  assert.deepEqual(openaiBody({ prompt: "p", system: "s", jsonSchema: {}, model: "m", web: true }).tools, [{ type: "web_search" }]);
});

test("ask() on OpenAI: a bad answer is asked once more; twice bad is an error with both costs", async () => {
  const ok = fakeOpenAI([reply("not json"), reply('{"title":"x","score":2}')]);
  const r = await ask("p", answer, { env: ENV, llm: LLM, fetch: ok.fetch });
  assert.equal(ok.calls.length, 2);
  assert.match(String(ok.calls[1]!.body.input), /didn't match the JSON schema \(not JSON\)/);
  assert.equal(r.data.score, 2);
  assert.equal(r.usage.usd, 2 * 1.2);

  const bad = fakeOpenAI([reply('{"title":1}')]);
  const e = await ask("p", answer, { env: ENV, llm: LLM, fetch: bad.fetch }).catch((x: unknown) => x);
  assert.ok(e instanceof ClaudeError);
  assert.match(e.message, /OpenAI's answer doesn't match the schema/);
  assert.deepEqual([e.usage.usd, e.usage.provider], [2 * 1.2, "openai"]);
});

test("ask() on OpenAI: a refused key says where to fix it; no key never calls OpenAI", async () => {
  const denied = fakeOpenAI([{ error: { message: "Incorrect API key provided" } }], 401);
  await assert.rejects(ask("p", answer, { env: ENV, llm: LLM, fetch: denied.fetch }), /Incorrect API key provided \(check the OpenAI API key\)/);
  const none = fakeOpenAI([reply("{}")]);
  await assert.rejects(ask("p", answer, { env: { SHORTS_OWN_KEYS: "1" }, llm: LLM, fetch: none.fetch }), /Add your OpenAI API key/);
  assert.equal(none.calls.length, 0);
});

test("Claude without the user's key: ask() and work() stop before starting claude", async () => {
  let spawned = 0;
  const spawn = (() => (spawned++, null)) as never;
  const env = { SHORTS_OWN_KEYS: "1" };
  await assert.rejects(ask("p", answer, { env, llm: { provider: "claude", openaiModel: "x" }, spawn }), /Add your Claude API key/);
  await assert.rejects(work("p", { cwd: ".", allowedTools: ["Read"], env, spawn }), /video edits and the frame check always use Claude/);
  assert.equal(spawned, 0);
});

test("openaiCost: tokens × the model's price from features.yml; an unknown model is costed like the default (gpt-6-luna)", () => {
  assert.equal(openaiCost("gpt-5.4", { input_tokens: 1_000_000, output_tokens: 1_000_000 }), 17.5);
  assert.equal(openaiCost("gpt-9-unknown", { input_tokens: 1_000_000 }), 0.1);
  assert.equal(openaiCost("gpt-5.4-mini", undefined, 3), 0.03);
});

test("settings: provider and models are saved; a bad model name is refused", () => {
  const raw: Record<string, unknown> = { models: { text: "sonnet", research: "sonnet", video: "opus" } };
  applySettings(raw, settingsInputSchema.parse({ provider: "openai", openaiModel: "gpt-5.4" }));
  assert.deepEqual(raw.llm, { provider: "openai", openaiModel: "gpt-5.4" });
  applySettings(raw, settingsInputSchema.parse({ claudeModel: "haiku" }));
  assert.deepEqual(raw.models, { text: "haiku", research: "haiku", video: "opus" });
  applySettings(raw, settingsInputSchema.parse({ provider: "claude" }));
  assert.deepEqual(raw.llm, { provider: "claude", openaiModel: "gpt-5.4" });
  assert.equal(settingsInputSchema.safeParse({ openaiModel: "GPT 5; rm" }).success, false);
  assert.equal(settingsInputSchema.safeParse({ claudeModel: "gpt-5" }).success, false);
});

test("spend this month by AI: OpenAI entries apart, older ones count as Claude, other months left out", (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-spend-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root);
  const now = new Date(2026, 11, 6, 12);
  const a = store.runState("2026-12-02");
  a.addCost(0.5, 1, "script");
  a.addCost(0.25, 1, "hooks", "openai");
  const b = store.runState("2026-11-30");
  b.addCost(9, 1, "script");
  assert.deepEqual(spendThisMonth(store, now), { month: "2026-12", claude: 0.5, openai: 0.25, gemini: 0 });
  assert.deepEqual(store.runState("2026-12-02").costs.map((c) => c.provider ?? "claude"), ["claude", "openai"]);
});
