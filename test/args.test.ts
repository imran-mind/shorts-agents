import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRunArgs } from "../src/lib/args.ts";
import { requestLine } from "../src/agents/strategy.ts";

test("run options: --new and --topic", () => {
  assert.deepEqual(parseRunArgs([]), { fresh: false });
  assert.deepEqual(parseRunArgs(["--new", "--topic", "  what is a RAG pipeline "]), { fresh: true, topic: "what is a RAG pipeline" });
  assert.throws(() => parseRunArgs(["--topic"]), /Unknown option "--topic"/);
  assert.throws(() => parseRunArgs(["--fast"]), /Unknown option "--fast"/);
});

test("strategy prompt line for the owner's topic", () => {
  assert.equal(requestLine(undefined), "");
  assert.match(requestLine("what is a RAG pipeline"), /^The owner asked for this topic today: "what is a RAG pipeline"\. Use exactly this topic/);
});
