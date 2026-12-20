import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { lastJson, nextEpisodeId, run, startEarlyVoice, type ScriptsFile, type VideoDeps } from "../src/agents/video.ts";
import { episodeIdsIn } from "../src/lib/episodefiles.ts";
import type { ask } from "../src/lib/llm.ts";
import type { ScenePlan } from "../src/lib/scenes.ts";
import { cfg, createStore } from "../src/lib/store.ts";
import { venvPython, voiceArgs } from "../src/lib/video.ts";

test("episode IDs: next after the highest seen anywhere, never reused", () => {
  assert.equal(nextEpisodeId([]), "e01");
  assert.equal(nextEpisodeId(["e01", "e09", "e03", "placeholder"]), "e10");
  assert.equal(nextEpisodeId(["e99"]), "e100");
});

test("lastJson reads the summary line after other output", () => {
  assert.deepEqual(lastJson('Downloading...\n{"a":1}\nWarning: x\n{"b":2}\n'), { b: 2 });
  assert.throws(() => lastJson("no json here"), /Expected a JSON summary/);
});

const LINES = ["Your [A P I|API] leaks. Why?", "It only reads.", "and that's how I knew"];
const PLAN: ScenePlan = {
  mood: "tense",
  scenes: [
    { line: 0, scene: "QuestionCard", cueWord: "API", props: { question: "Why does it leak?" } },
    { line: 1, scene: "BigText", cueWord: "reads", props: { text: "Read only" } },
    { line: 2, scene: "LoopEnd", cueWord: "knew", props: { text: "How I knew" } },
  ],
};

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "shorts-video-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const videoDir = join(root, "video");
  mkdirSync(join(videoDir, "tts", ".venv", "Scripts"), { recursive: true });
  mkdirSync(join(videoDir, "tts", ".venv", "bin"), { recursive: true });
  writeFileSync(venvPython(videoDir), "");
  writeFileSync(join(videoDir, "PRODUCTION-GUIDE.md"), "# Production guide\nOne scene per line.");
  mkdirSync(join(videoDir, "public", "music", "tense"), { recursive: true });
  writeFileSync(join(videoDir, "public", "music", "tense", "drive.mp3"), "");
  writeFileSync(join(videoDir, "src.keep"), "");
  const store = createStore(join(root, "data-root"));
  const calls: string[] = [];
  const fakeExec = (async (cmd: string, args: string[]) => {
    calls.push([cmd.endsWith("python.exe") || cmd.endsWith("python") ? "python" : "node", ...args].join(" "));
    if (args[0] === "tts/voice.py") return 'Loading model\n{"episode":"x","duration":12.5,"words":11,"lines":3,"fallbackLines":[]}\n';
    return JSON.stringify({ sheet: join(videoDir, "out", "review", `${args[1]}.jpg`), tiles: 36, seconds: 5 });
  }) as VideoDeps["exec"];
  const fakeAsk = (async (_p: string, schema: { parse(v: unknown): unknown }) => ({ data: schema.parse(PLAN), usage: { usd: 0.04, ms: 5 } })) as typeof ask;
  const deps: VideoDeps = { store: { ...store, cfg }, ask: fakeAsk, exec: fakeExec, videoDir, env: { GOOGLE_TTS_API_KEY: "k" } };
  const state = store.runState("2026-12-05");
  state.script = { slug: "decode-vs-verify", title: "T", lines: [...LINES], hook: "h", hookType: "Story", words: 11 };
  state.factcheck = { pass: true };
  state.style = "neon";
  return { store, state, deps, calls, videoDir };
}

test("video: assigns an ID, writes the exact script, voices, plans, picks music, makes the sheet", async (t) => {
  const s = setup(t);
  s.store.posted.set([{ episode: "e04", title: "old" }]);
  await run(s.state, s.deps);

  assert.equal(s.state.episode, "e05");
  const scripts = { e05: JSON.parse(readFileSync(join(s.videoDir, "src", "scripts", "e05.json"), "utf8")) } as ScriptsFile;
  assert.deepEqual(scripts.e05, { slug: "decode-vs-verify", title: "T", lines: LINES, style: "neon", music: "tense/drive.mp3", layout: "reel", editing: "clean" });
  assert.equal(s.state.layout, "reel"); // E22: the default layout, pinned on the run
  assert.deepEqual(s.state.editing, { editing: "clean", captions: null }); // E31: the editing style, pinned the same way
  assert.deepEqual(JSON.parse(readFileSync(join(s.videoDir, "src", "plans", "e05.json"), "utf8")), PLAN);
  assert.deepEqual(s.calls, [`python ${voiceArgs("e05", cfg().video, { GOOGLE_TTS_API_KEY: "k" }).args.join(" ")}`, "node scripts/sheet.mjs e05"]);
  const video = s.state.video as { mood: string; music: string; duration: number; scenes: string[] };
  assert.deepEqual([video.mood, video.music, video.duration, video.scenes.length], ["tense", "tense/drive.mp3", 12.5, 3]);
  assert.equal(s.state.costs.at(-1)?.step, "video");

  // A re-run keeps the same episode ID.
  await run(s.state, s.deps);
  assert.equal(s.state.episode, "e05");
  assert.deepEqual(readdirSync(join(s.videoDir, "src", "scripts")), ["e05.json"]);
});

test("video refuses a script that hasn't passed the fact check", async (t) => {
  const s = setup(t);
  s.state.factcheck = { pass: false };
  await assert.rejects(run(s.state, s.deps), /hasn't passed the fact check/);
});

test("video explains a missing Python venv", async (t) => {
  const s = setup(t);
  rmSync(join(s.videoDir, "tts"), { recursive: true });
  await assert.rejects(run(s.state, s.deps), /Kokoro's Python venv is missing/);
});

test("voice: Google with GOOGLE_TTS_API_KEY, Kokoro (with a note) without it", () => {
  const v = { engine: "google" as const, voice: "en-IN-Chirp3-HD-Fenrir", kokoroVoice: "af_heart", hinglishVoice: "hi-IN-Chirp3-HD-Fenrir" };
  assert.deepEqual(voiceArgs("e05", v, { GOOGLE_TTS_API_KEY: "k" }), { args: ["tts/voice.py", "e05", "--engine", "google", "--voice", "en-IN-Chirp3-HD-Fenrir"] });
  const none = voiceArgs("e05", v, {});
  assert.deepEqual(none.args, ["tts/voice.py", "e05", "--voice", "af_heart"]);
  assert.equal(none.note, "no Google voice key (Profile → Audio settings), so the free Kokoro voice af_heart voiced it instead of en-IN-Chirp3-HD-Fenrir");
  // Kokoro speaks with its own voice, never a Google name.
  assert.deepEqual(voiceArgs("e05", { ...v, engine: "kokoro", kokoroVoice: "hm_omega" }, {}), { args: ["tts/voice.py", "e05", "--voice", "hm_omega"] });
  // Hinglish videos use the Hinglish voice.
  assert.deepEqual(voiceArgs("e05", v, { GOOGLE_TTS_API_KEY: "k" }, "hinglish").args.slice(-1), ["hi-IN-Chirp3-HD-Fenrir"]);
});

test("voice (E18): Fish Audio and Sarvam speak with the user's clone, given the key and a clone; else Kokoro says what's missing", () => {
  const base = { voice: "en-IN-Chirp3-HD-Fenrir", kokoroVoice: "af_heart", hinglishVoice: "hi-IN-Chirp3-HD-Fenrir" };
  const clones = { fish: { "en-IN": { id: "fish-model-1" } }, sarvam: { "hi-IN": { id: "svc-123" } } };
  const fish = { ...base, engine: "fish" as const, fishModel: "s2.1-pro" as const, clones };
  assert.deepEqual(voiceArgs("e05", fish, { FISH_AUDIO_API_KEY: "f" }).args, ["tts/voice.py", "e05", "--engine", "fish", "--voice", "fish-model-1", "--model", "s2.1-pro", "--lang", "en-IN"]);
  // #87: no Hindi clone at Fish yet: the English one speaks the Hinglish video, and the note says to make a Hindi one.
  const fallback = voiceArgs("e05", { ...fish, fishModel: undefined }, { FISH_AUDIO_API_KEY: "f" }, "hinglish");
  assert.deepEqual(fallback.args.slice(-6), ["--voice", "fish-model-1", "--model", "s3-pro-free", "--lang", "hi-IN"]);
  assert.deepEqual(fallback.clone, { language: "en-IN", fallback: true });
  assert.match(fallback.note ?? "", /no Hindi voice clone yet, so your English one voiced it: create a Hindi voice clone/);
  // With both, each language speaks with its own clone.
  const both = { ...fish, clones: { fish: { "en-IN": { id: "fish-en" }, "hi-IN": { id: "fish-hi" } } } };
  assert.equal(voiceArgs("e05", both, { FISH_AUDIO_API_KEY: "f" }, "hinglish").args[5], "fish-hi");
  assert.deepEqual(voiceArgs("e05", both, { FISH_AUDIO_API_KEY: "f" }, "english").clone, { language: "en-IN", fallback: false });
  assert.equal(voiceArgs("e05", both, { FISH_AUDIO_API_KEY: "f" }, "english").args[5], "fish-en");
  const sarvam = { ...base, engine: "sarvam" as const, clones, sarvamVoice: "clone", sarvamHinglishVoice: "clone" }; // S18.6: the clone is picked as the Sarvam voice
  assert.deepEqual(voiceArgs("e05", sarvam, { SARVAM_API_KEY: "s" }, "hinglish"), { args: ["tts/voice.py", "e05", "--engine", "sarvam", "--voice", "svc-123", "--clone", "--lang", "hi-IN"], clone: { language: "hi-IN", fallback: false } });

  const noKey = voiceArgs("e05", fish, { SARVAM_API_KEY: "s" });
  assert.deepEqual(noKey.args, ["tts/voice.py", "e05", "--voice", "af_heart"]);
  assert.equal(noKey.note, "no Fish Audio key (Profile → Audio settings), so the free Kokoro voice af_heart voiced it");
  const noClone = voiceArgs("e05", { ...sarvam, clones: { fish: clones.fish } }, { SARVAM_API_KEY: "s" });
  assert.deepEqual(noClone.args, ["tts/voice.py", "e05", "--voice", "af_heart"]);
  assert.equal(noClone.note, "no cloned voice at Sarvam yet (Profile → Audio settings → record your voice), so the free Kokoro voice af_heart voiced it");
});

test("video: without the voice key the run notes the Kokoro fallback", async (t) => {
  const s = setup(t);
  await run(s.state, { ...s.deps, env: {} });
  assert.equal(s.calls[0], `python tts/voice.py e01 --voice ${cfg().video.kokoroVoice}`);
  assert.ok(s.state.log.some((l) => /no Fish Audio key/.test(l))); // E21: config.json's voice is Fish (the cheapest)
});

test("video (E33, issue #45): a retry reuses the voice and scene plan made from the same words (no new cost, same audio)", async (t) => {
  const s = setup(t);
  await run(s.state, s.deps);
  const ep = s.state.episode as string;
  // The voice step's files, as voice.py leaves them.
  mkdirSync(join(s.videoDir, "public", "voice"), { recursive: true });
  mkdirSync(join(s.videoDir, "src", "timing"), { recursive: true });
  writeFileSync(join(s.videoDir, "public", "voice", `${ep}.wav`), "wav");
  writeFileSync(join(s.videoDir, "src", "timing", `${ep}.json`), "{}");
  const costs = s.state.costs.length;
  s.calls.length = 0;
  await run(s.state, s.deps);
  assert.deepEqual(s.calls, [`node scripts/sheet.mjs ${ep}`]); // no voice made again
  assert.equal(s.state.costs.length, costs); // no new scene plan paid for
  assert.match(s.state.log.join("\n"), /reused the voice[\s\S]*reused the scene plan/);
  // New words: both are made again.
  (s.state.script as { lines: string[] }).lines = [...LINES.slice(0, 2), "and that's how I knew it."];
  s.calls.length = 0;
  await run(s.state, s.deps);
  assert.equal(s.calls[0]?.startsWith("python"), true);
  assert.equal(s.state.costs.length, costs + 1);
});

test("video (S41.2): the voice and the scene plan are made at the same time", async (t) => {
  const s = setup(t);
  const events: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const exec0 = s.deps.exec;
  s.deps.exec = (async (cmd: string, args: string[], cwd: string) => {
    if (args[0] === "tts/voice.py") {
      events.push("voice start");
      await gate; // the voice waits until the plan has been asked for
      events.push("voice end");
    }
    return exec0(cmd, args, cwd);
  }) as VideoDeps["exec"];
  const ask0 = s.deps.ask;
  s.deps.ask = (async (...a: Parameters<typeof ask>) => {
    events.push("plan start");
    release();
    return ask0(...a);
  }) as typeof ask;
  await run(s.state, s.deps);
  assert.deepEqual(events.slice(0, 2).sort(), ["plan start", "voice start"]);
  assert.ok(events.indexOf("plan start") < events.indexOf("voice end"));
  assert.equal(s.calls.at(-1), `node scripts/sheet.mjs ${s.state.episode}`); // the sheet after both
});

test("video (S41.2): a failed voice fails the step after the plan has finished (no cost lost)", async (t) => {
  const s = setup(t);
  s.deps.exec = (async (_c: string, args: string[]) => {
    if (args[0] === "tts/voice.py") throw new Error("voice.py failed (exit 1)");
    return "{}";
  }) as VideoDeps["exec"];
  await assert.rejects(run(s.state, s.deps), /voice\.py failed/);
  assert.equal(s.state.costs.length, 1); // the plan's call is still recorded
});

test("video (S41.4): cues are fitted to the voice's timing, and cached voice lines are noted", async (t) => {
  const s = setup(t);
  const exec0 = s.deps.exec;
  s.deps.exec = (async (cmd: string, args: string[], cwd: string) => {
    if (args[0] === "tts/voice.py") {
      const w = (text: string, start: number, end: number, line: number, shown = text) => ({ text, shown, start, end, line });
      mkdirSync(join(s.videoDir, "src", "timing"), { recursive: true });
      writeFileSync(
        join(s.videoDir, "src", "timing", `${args[1]}.json`),
        JSON.stringify({
          duration: 6,
          lines: [{ s: 0, e: 1.5 }, { s: 1.8, e: 3 }, { s: 3.2, e: 6 }],
          words: [w("Your", 0, 0.3, 0), w("A", 0.3, 0.4, 0, "API"), w("It", 1.8, 2, 1), w("reads", 2, 2.5, 1), w("and", 3.2, 3.5, 2), w("knew", 5.6, 6, 2)],
        }),
      );
      return '{"duration":6,"words":6,"lines":3,"fallbackLines":[],"cachedLines":2}\n';
    }
    return exec0(cmd, args, cwd);
  }) as VideoDeps["exec"];
  await run(s.state, s.deps);
  const plan = JSON.parse(readFileSync(join(s.videoDir, "src", "plans", `${s.state.episode}.json`), "utf8")) as ScenePlan;
  assert.deepEqual(plan.scenes.map((x) => x.cueWord), ["API", "reads", "and"]);
  const log = s.state.log.join("\n");
  assert.match(log, /2 of 3 lines from the voice cache/);
  assert.match(log, /1 scene cue moved to fit the voice \(line 2: knew → and\)/);
});

test("S43.5: the free voice speaks the lines into the cache beside the fact check; the video step waits for it; a paid voice never starts early", async (t) => {
  const s = setup(t);
  const google = () => ({ ...cfg(), video: { ...cfg().video, engine: "google" as const } });
  startEarlyVoice(s.state, { ...s.deps, store: { cfg: google } }); // Google has a key here: paid per character
  assert.deepEqual(s.calls, []);
  const order: string[] = [];
  const exec = (async (cmd: string, args: string[], cwd: string) => {
    const warm = args.includes("--warm");
    if (warm) {
      assert.deepEqual(JSON.parse(readFileSync(args.at(-1)!, "utf8")), { lines: [...LINES] });
      await new Promise((r) => setTimeout(r, 30));
    }
    order.push(warm ? "warm" : args[0]!);
    return s.deps.exec(cmd, args, cwd);
  }) as VideoDeps["exec"];
  const free = { ...s.deps, exec, env: {} };
  startEarlyVoice(s.state, free);
  await run(s.state, free);
  assert.deepEqual(order.slice(0, 2), ["warm", "tts/voice.py"]);
  assert.ok(!episodeIdsIn(s.videoDir).includes("warm"), "no episode file is made for it");
});
