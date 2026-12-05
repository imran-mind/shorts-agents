import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { FALLBACK_HOOK, pickHook, run, type ScriptDeps } from "../src/agents/script.ts";
import type { ask } from "../src/lib/llm.ts";
import type { ScriptOutput } from "../src/lib/schemas.ts";
import { checkScript, shown, spoken, spokenWords, totalWords } from "../src/lib/scriptCheck.ts";
import { cfg, createStore } from "../src/lib/store.ts";

const LIMITS = { minWords: 170, maxWords: 210, minLines: 12, maxLines: 16 };

/** A valid 14-line script of 182 spoken words (13 per line). */
function goodScript(): ScriptOutput {
  const line = "one two three four five six seven eight nine ten eleven twelve thirteen.";
  const lines = Array.from({ length: 14 }, () => line);
  lines[0] = "You shipped this bug a hundred times, so why does it keep coming back?"; // 14 words
  lines[13] = "So one click turns into two orders when the server forgets it."; // 12 words: the takeaway
  return { slug: "junior-vs-senior", title: "Junior vs senior code", lines };
}

test("markup: the voice reads the left side, captions show the right side", () => {
  const line = "Your [A P I|API] call hit [mongo D B|MongoDB] in [nineteen eighty one|1981].";
  assert.equal(spoken(line), "Your A P I call hit mongo D B in nineteen eighty one.");
  assert.equal(shown(line), "Your API call hit MongoDB in 1981.");
  assert.equal(spokenWords(line), 13);
  assert.equal(spokenWords("Clunk. — Nope!"), 2); // punctuation alone isn't a word
});

test("a script that follows every rule passes", () => {
  const s = goodScript();
  assert.equal(totalWords(s.lines), 182);
  assert.deepEqual(checkScript(s, LIMITS), []);
});

test("line count and total words must be in range", () => {
  const short = { ...goodScript(), lines: goodScript().lines.slice(0, 11) };
  assert.deepEqual(checkScript(short, LIMITS), [
    "11 lines; it must have 12 to 16",
    "144 spoken words; it must have 170 to 210",
  ]);
  const long = { ...goodScript(), lines: [...goodScript().lines.slice(0, 13), ...goodScript().lines.slice(0, 4)] };
  assert.ok(checkScript(long, LIMITS).includes("17 lines; it must have 12 to 16"));
});

test("markup counts the spoken side toward the word total", () => {
  const s = goodScript();
  s.lines[1] = "one two three four five six seven eight nine ten eleven [A P I|API]."; // 11 + 3 spoken = 14
  assert.equal(totalWords(s.lines), 183);
});

test("no line over 22 words; no empty lines", () => {
  const s = goodScript();
  s.lines[3] = Array.from({ length: 23 }, (_, i) => `w${i}`).join(" ");
  s.lines[4] = " ";
  const failures = checkScript(s, { minWords: 0, maxWords: 999, minLines: 12, maxLines: 16 });
  assert.ok(failures.includes("line 3 has 23 words; at most 22"));
  assert.ok(failures.includes("line 4 is empty"));
});

test("the last line is the complete takeaway: it ends with . or !, never ? … or a half sentence", () => {
  const base = "So one click turns into two orders when the server forgets it";
  for (const end of [".", "!", ".\"", "!)"]) {
    const s = goodScript();
    s.lines[13] = `${base}${end}`;
    assert.deepEqual(checkScript(s, LIMITS), [], end);
  }
  for (const end of ["?", "...", "…", "", ","]) {
    const s = goodScript();
    s.lines[13] = `${base}${end}`;
    assert.match(checkScript(s, LIMITS).join(), /last line ends with .*complete takeaway/, JSON.stringify(end));
  }
  const s = goodScript();
  s.lines[13] = "So that is why we call it an [A P I|API]."; // markup at the end: the shown side counts
  assert.deepEqual(checkScript(s, { ...LIMITS, minWords: 0 }), []);
});

test("unfilled hook slots, unmatched brackets and bad slugs are caught", () => {
  const s = goodScript();
  s.lines[0] = "Almost every developer gets [this] wrong, so why does nobody ever talk about it here?";
  s.lines[2] = "one two three four five six [seven eight nine ten eleven twelve thirteen";
  s.slug = "Junior_vs_Senior";
  const failures = checkScript(s, { minWords: 0, maxWords: 999, minLines: 12, maxLines: 16 });
  assert.match(failures.join("\n"), /line 0 has an unfilled \[slot\]/);
  assert.match(failures.join("\n"), /line 2 has an unmatched bracket/);
  assert.match(failures.join("\n"), /slug "Junior_vs_Senior" must be kebab-case/);
  assert.equal(checkScript({ ...goodScript(), slug: "one" }, LIMITS).length, 1);
  assert.equal(checkScript({ ...goodScript(), slug: "one-two-three-four" }, LIMITS).length, 1);
});

test("pickHook takes one of the top 5 by multiple, or the fallback", () => {
  const bank = [1, 9, 3, 7, 5, 8, 2].map((m) => ({ hook: `h${m}`, type: "Myth", multiple: m, added: "x" }));
  const picks = [0, 0.2, 0.4, 0.6, 0.99].map((r) => pickHook(bank, () => r).hook);
  assert.deepEqual(picks, ["h9", "h8", "h7", "h5", "h3"]);
  assert.deepEqual(pickHook([], () => 0.5), FALLBACK_HOOK);
});

// ---------- The step, with a fake Claude ----------

function setup(t: TestContext, answers: ScriptOutput[]) {
  const root = mkdtempSync(join(tmpdir(), "shorts-script-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root);
  store.hookBank.set([{ hook: "Your [code] has a bug you can't see. Can you spot it?", type: "Question", multiple: 9, added: "x" }]);
  store.lessons.set([{ lesson: "Show code in the first second", from: "e03", date: "x" }]);
  const prompts: string[] = [];
  const fakeAsk = (async (text: string, schema: { parse(v: unknown): unknown }) => {
    prompts.push(text);
    return { data: schema.parse(answers[prompts.length - 1] ?? answers.at(-1)), usage: { usd: 0.02, ms: 400 } };
  }) as typeof ask;
  const seventy = () => ({ ...cfg(), language: "hinglish" as const, script: { ...cfg().script, targetSeconds: 70, wordsPerSecond: { english: 2.6, hinglish: 2.6 } } });
  const deps: ScriptDeps = { store: { ...store, cfg: seventy }, ask: fakeAsk, random: () => 0 };
  const state = store.runState("2026-11-28");
  state.topic = { topic: "double orders", fromMap: true, angle: "split screen", twist: "disabling the button isn't enough", why: "w" };
  return { state, deps, prompts };
}

test("script sends topic, hook, lessons and limits, and saves a valid script", async (t) => {
  const s = setup(t, [goodScript()]);
  await run(s.state, s.deps);
  const sent = s.prompts[0] ?? "";
  for (const part of ["Today's topic: double orders", "disabling the button isn't enough", "Your [code] has a bug you can't see", "- Show code in the first second", "14 to 20 lines, 164 to 200 spoken words", "Around line 10 comes the twist", "Language: Write everything viewers hear or see in Hinglish"])
    assert.ok(sent.includes(part), part);
  assert.doesNotMatch(sent, /\{\{/);
  const saved = s.state.script as ScriptOutput & { hookType: string; words: number };
  assert.deepEqual([saved.slug, saved.lines.length, saved.words, saved.hookType], ["junior-vs-senior", 14, 182, "Question"]);
  // The run keeps the settings it was written with.
  assert.deepEqual(s.state.settings, { language: "hinglish", targetSeconds: 70 });
});

test("the takeaway goes into the prompt; a run from before S3.7 (no takeaway) uses its twist", async (t) => {
  const withTakeaway = setup(t, [goodScript()]);
  withTakeaway.state.topic = { ...(withTakeaway.state.topic as object), takeaway: "A server needs a key to spot the same order twice." };
  await run(withTakeaway.state, withTakeaway.deps);
  assert.ok(withTakeaway.prompts[0]?.includes("The takeaway (what the viewer must leave with): A server needs a key to spot the same order twice."));
  assert.ok(withTakeaway.prompts[0]?.includes("The last line is the takeaway"));

  const old = setup(t, [goodScript()]); // its topic has no takeaway
  await run(old.state, old.deps);
  assert.ok(old.prompts[0]?.includes("The takeaway (what the viewer must leave with): disabling the button isn't enough"));
});

test("a failing script gets one retry with the failures listed, then the step fails", async (t) => {
  const bad = { ...goodScript(), lines: goodScript().lines.slice(0, 10) };
  const fixed = setup(t, [bad, goodScript()]);
  await run(fixed.state, fixed.deps);
  assert.equal(fixed.prompts.length, 2);
  assert.match(fixed.prompts[1] ?? "", /broke these rules[\s\S]*- 10 lines; it must have 14 to 20[\s\S]*Previous script:\n0: You shipped/);
  assert.equal(fixed.state.costUsd, 0.04);

  const failing = setup(t, [bad]);
  await assert.rejects(run(failing.state, failing.deps), /still breaks the rules after a retry: 10 lines/);
});

test("no topic yet: a clear error", async (t) => {
  const s = setup(t, [goodScript()]);
  s.state.topic = undefined;
  await assert.rejects(run(s.state, s.deps), /run `step strategy` first/);
});
