import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { z } from "zod";
import { ask, ClaudeError, describeTool, eventLines, parseReply, work, type SpawnClaude } from "../src/lib/llm.ts";
import { setLive } from "../src/lib/live.ts";

// Live lines are captured, so the test output stays quiet and tests can read them.
const liveLines: string[] = [];
const NL = String.fromCharCode(10);
setLive((l) => void liveLines.push(l));

/** A fake `claude` that reads its stdin, prints `out`, and records how it was called. */
function fakeClaude(out: unknown, { code = 0, stderr = "" } = {}) {
  const call = { command: "", args: [] as string[], cwd: "", stdin: "" };
  const fake: SpawnClaude = (command, args, { cwd }) => {
    Object.assign(call, { command, args, cwd });
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    });
    void (async () => {
      call.stdin = await text(child.stdin);
      const ended = Promise.all([EventEmitter.once(child.stdout, "end"), EventEmitter.once(child.stderr, "end")]);
      child.stdout.end(typeof out === "string" ? out : JSON.stringify(out));
      child.stderr.end(stderr);
      await ended;
      child.emit("close", code);
    })();
    return child as unknown as ChildProcessWithoutNullStreams;
  };
  return { call, spawn: fake };
}

const reply = (extra: object) => ({
  type: "result", subtype: "success", is_error: false, result: "", total_cost_usd: 0.012, duration_ms: 3400, ...extra,
});
const schema = z.object({ greeting: z.string() });
const flag = (args: string[], name: string) => args[args.indexOf(name) + 1];

/** Asserts a ClaudeError matching every pattern, and returns it. */
async function failure(p: Promise<unknown>, ...patterns: RegExp[]): Promise<ClaudeError> {
  const e = await p.then(() => assert.fail("expected a ClaudeError"), (e: unknown) => e);
  assert.ok(e instanceof ClaudeError, String(e));
  for (const pattern of patterns) assert.match(e.message, pattern);
  return e;
}

test("ask returns validated data and usage, with the prompt on stdin", async () => {
  const fake = fakeClaude(reply({ structured_output: { greeting: "héllo" } }));
  const prompt = 'Say "hi" & 100% → ok\nsecond line';
  const r = await ask(prompt, schema, { model: "opus", spawn: fake.spawn });
  assert.deepEqual(r, { data: { greeting: "héllo" }, usage: { usd: 0.012, ms: 3400, model: "opus", label: "thinking" } }); // E23: the model that answered

  const { command, args, stdin } = fake.call;
  assert.equal(command, "claude");
  assert.equal(stdin, prompt);
  assert.ok(!args.includes(prompt));
  for (const f of ["-p", "--no-session-persistence", "--strict-mcp-config"]) assert.ok(args.includes(f), f);
  assert.equal(flag(args, "--output-format"), "stream-json");
  assert.ok(args.includes("--verbose"));
  assert.equal(flag(args, "--model"), "opus");
  assert.equal(flag(args, "--tools"), "");
  assert.ok(!args.includes("--allowedTools"));
  assert.deepEqual(JSON.parse(flag(args, "--json-schema") ?? ""), {
    type: "object",
    properties: { greeting: { type: "string" } },
    required: ["greeting"],
    additionalProperties: false,
  });
});

test("ask enables and allows only the listed tools; model defaults to the config", async () => {
  const fake = fakeClaude(reply({ structured_output: { greeting: "hi" } }));
  await ask("x", schema, { tools: ["WebSearch", "WebFetch"], spawn: fake.spawn });
  assert.equal(flag(fake.call.args, "--tools"), "WebSearch,WebFetch");
  assert.equal(flag(fake.call.args, "--allowedTools"), "WebSearch,WebFetch");
  assert.equal(flag(fake.call.args, "--model"), "haiku"); // E21: config.json defaults to the cheapest
});

test("ask reads the result from verbose (array) output", async () => {
  const fake = fakeClaude([{ type: "system" }, reply({ structured_output: { greeting: "hi" } })]);
  assert.equal((await ask("x", schema, { spawn: fake.spawn })).data.greeting, "hi");
});

test("is_error is reported with its cost", async () => {
  const fake = fakeClaude(reply({ is_error: true, result: "Usage limit reached" }), { code: 1 });
  const e = await failure(ask("x", schema, { spawn: fake.spawn }), /Claude reported an error: Usage limit reached/);
  assert.deepEqual({ usd: e.usage.usd, ms: e.usage.ms }, { usd: 0.012, ms: 3400 });
  assert.equal(e.transient, false); // a usage limit isn't worth retrying
});

test("signed out gives the fix, from JSON or plain text", async () => {
  const said = "Not logged in · Please run /login";
  for (const fake of [
    fakeClaude(reply({ is_error: true, result: said }), { code: 1 }),
    fakeClaude("", { code: 1, stderr: said }),
  ])
    await failure(ask("x", schema, { spawn: fake.spawn }), /isn't signed in: run `claude`, type \/login/);
});

test("malformed output shows the exit code and the first 500 characters", async () => {
  const fake = fakeClaude("<".repeat(600), { code: 3 });
  const e = await failure(ask("x", schema, { spawn: fake.spawn }), /code 3 and no valid JSON/);
  assert.equal(e.message.split("<").length - 1, 500);
});

test("schema mismatch names the field and shows the first 500 characters", async () => {
  const fake = fakeClaude(reply({ structured_output: { greeting: 42, pad: "z".repeat(600) } }));
  const e = await failure(ask("x", schema, { spawn: fake.spawn }), /doesn't match the schema/, /greeting/, /"greeting":42/);
  assert.equal(e.message.split("Got: ")[1]?.length, 500);
  assert.equal(e.usage.usd, 0.012);
});

test("missing structured_output is a schema mismatch, not a crash", async () => {
  const fake = fakeClaude(reply({ result: "plain words" }));
  await failure(ask("x", schema, { spawn: fake.spawn }), /doesn't match the schema/, /Got: plain words/);
});

test("a missing CLI says how to fix it (real spawn, no such program)", async () => {
  const missing: SpawnClaude = (_command, args, options) => spawn("no-such-claude-cli", args, options);
  await failure(ask("x", schema, { spawn: missing }), /install Claude Code/);
});

test("work passes cwd, tools, denied rules and extra folders (no acceptEdits: only the named edits), and returns the text", async () => {
  const fake = fakeClaude(reply({ result: "CLEAN" }));
  const r = await work("check it", {
    cwd: "video", allowedTools: ["Read", "Bash(npx tsc:*)"], disallowedTools: ["Read(./**/e03.*)", "Read(./**/e03-*)"], addDirs: ["a b", "c"], spawn: fake.spawn,
  });
  assert.deepEqual({ ...r, usage: { usd: r.usage.usd, ms: r.usage.ms } }, { text: "CLEAN", usage: { usd: 0.012, ms: 3400 } });
  assert.ok(r.usage.model, "work() says which model ran (E23)");
  const { args, cwd, stdin } = fake.call;
  assert.equal(cwd, "video");
  assert.equal(stdin, "check it");
  assert.equal(flag(args, "--allowedTools"), "Read,Bash(npx tsc:*)");
  assert.ok(!args.includes("--permission-mode") && !args.includes("acceptEdits"));
  assert.equal(flag(args, "--disallowedTools"), "Read(./**/e03.*),Read(./**/e03-*)");
  assert.equal(flag(args, "--model"), "sonnet"); // E21: the video model default
  assert.deepEqual(args.slice(-4), ["--add-dir", "a b", "--add-dir", "c"]);
});

test("work refuses an empty tool list", async () => {
  await assert.rejects(work("x", { cwd: ".", allowedTools: [] }), /explicit allowedTools/);
});

test("stream-json: tool calls show live as they come; the result line gives the data; a closing line with cost", async () => {
  liveLines.length = 0;
  const events = [
    { type: "system", subtype: "init" },
    { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "WebSearch", input: { query: "RAG Lewis 2020" } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "…" }] } },
    { type: "assistant", message: { content: [{ type: "tool_use", id: "t2", name: "WebFetch", input: { url: "https://www.arxiv.org/abs/2005.11401?x=1" } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t2", is_error: true, content: "403 Forbidden" }] } },
    { type: "assistant", message: { content: [{ type: "tool_use", id: "t3", name: "StructuredOutput", input: { greeting: "hi" } }] } },
    reply({ structured_output: { greeting: "hi" } }),
  ];
  const fake = fakeClaude(events.map((e) => JSON.stringify(e)).join(NL) + NL);
  const { data } = await ask("x", schema, { spawn: fake.spawn, model: "sonnet", label: "checking 14 lines" });
  assert.deepEqual(data, { greeting: "hi" });
  assert.deepEqual(liveLines, [
    "▸ Claude (sonnet): checking 14 lines…",
    '🔎 web search "RAG Lewis 2020"',
    "📄 reading arxiv.org/abs/2005.11401",
    "✗ WebFetch failed: 403 Forbidden",
    "✓ Claude done in 3.4 s · $0.01 · 2 tool uses",
  ]);
});

test("describeTool: one short line per tool; bookkeeping tools hidden", () => {
  assert.equal(describeTool("Read", { file_path: "C:/x/video/src/E07.tsx" }), "📖 reading E07.tsx");
  assert.equal(describeTool("Edit", { file_path: "/a/b/scene.tsx" }), "✎ editing scene.tsx");
  assert.equal(describeTool("Bash", { command: `node scripts/sheet.mjs e07${NL}rm x` }), "$ node scripts/sheet.mjs e07");
  assert.equal(describeTool("Grep", { pattern: "durationInFrames" }), "🔍 looking for durationInFrames");
  assert.equal(describeTool("mcp__playwright__browser_navigate", { url: "x" }), "🧩 playwright: browser_navigate");
  assert.equal(describeTool("Task", {}), "⚙ Task");
  assert.equal(describeTool("StructuredOutput", {}), null);
  assert.equal(describeTool("TodoWrite", {}), null);
  assert.ok(describeTool("WebSearch", { query: "q ".repeat(200) })!.length <= 110);
});

test("parseReply: the last result line of a stream, one object, or an array; else null", () => {
  assert.equal(parseReply(`{"type":"system"}${NL}${JSON.stringify(reply({ result: "a" }))}${NL}`)?.result, "a");
  assert.equal(parseReply(JSON.stringify(reply({ result: "b" })))?.result, "b");
  assert.equal(parseReply(JSON.stringify([{ type: "system" }, reply({ result: "c" })]))?.result, "c");
  assert.equal(parseReply(`{"type":"system"}${NL}not json`), null);
  assert.equal(eventLines().feed({ type: "assistant" }).length, 0);
});
