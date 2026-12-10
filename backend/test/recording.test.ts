// E32 (issue #16): Recording Studio: limits, the media check, the transcript → episode, the transcription client,
// the transcribe step and the video step on the creator's own voice.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { meanDb, run as transcribeStep, type TranscribeDeps } from "../src/agents/transcribe.ts";
import { recordedVoice, run as videoStep, type VideoDeps } from "../src/agents/video.ts";
import type { ask } from "../src/lib/llm.ts";
import {
  checkProbe,
  isSilent,
  parseRecordArgs,
  projectName,
  recordingLimits,
  slugOf,
  toEpisode,
  transcriptionCost,
  type HeardWord,
} from "../src/lib/recording.ts";
import type { ScenePlan } from "../src/lib/scenes.ts";
import { cfg, createStore } from "../src/lib/store.ts";
import { attachPunctuation, transcribe } from "../src/lib/transcribe.ts";
import { wavHeader } from "../src/lib/wav.ts";

/** Words spoken one every 0.4 s, with a 1 s pause before `pauseBefore`. */
function heard(text: string, pauseBefore = -1): HeardWord[] {
  let t = 0.2;
  return text.split(" ").map((word, i) => {
    if (i === pauseBefore) t += 1;
    const w = { word, start: t, end: t + 0.3 };
    t += 0.4;
    return w;
  });
}

test("limits: defaults, env overrides, and the transcription's 12-minute ceiling", () => {
  assert.deepEqual(recordingLimits({}), { maxMb: 200, maxMinutes: 10 });
  assert.deepEqual(recordingLimits({ RECORDING_MAX_MB: "500", RECORDING_MAX_MINUTES: "30" }), { maxMb: 500, maxMinutes: 12 });
  assert.deepEqual(recordingLimits({ RECORDING_MAX_MB: "x" }), { maxMb: 200, maxMinutes: 10 });
});

test("projectName and slugOf: safe, short, kebab-case", () => {
  assert.equal(projectName("C:\\Users\\me\\Why APIs fail.mp4"), "Why APIs fail");
  assert.equal(projectName("<script>.mov"), "script");
  assert.equal(projectName(""), "My recording");
  assert.equal(slugOf("Why APIs fail today"), "why-apis-fail");
  assert.equal(slugOf("Talk"), "talk-recording");
  assert.equal(slugOf("मेरी बात"), "recording");
});

test("checkProbe: needs a sound track, a length within the limit; tells video from audio", () => {
  const ok = { streams: [{ codec_type: "video" }, { codec_type: "audio" }], format: { duration: "62.5" } };
  assert.deepEqual(checkProbe(ok, 10), { seconds: 62.5, hasVideo: true });
  assert.deepEqual(checkProbe({ streams: [{ codec_type: "audio" }], format: { duration: "30" } }, 10), { seconds: 30, hasVideo: false });
  assert.throws(() => checkProbe({ streams: [{ codec_type: "video" }], format: { duration: "30" } }, 10), /no sound track/);
  assert.throws(() => checkProbe({}, 10), /couldn't be read/);
  assert.throws(() => checkProbe({ streams: [{ codec_type: "audio" }], format: { duration: "2" } }, 10), /shorter than 5 seconds/);
  assert.throws(() => checkProbe({ streams: [{ codec_type: "audio" }], format: { duration: "900" } }, 10), /15 minutes long; the limit is 10/);
});

test("silence: mean loudness of the samples", () => {
  assert.equal(meanDb(new Int16Array(100)), -Infinity);
  assert.ok(isSilent(meanDb(new Int16Array(100))));
  const speech = Int16Array.from({ length: 1600 }, (_, i) => Math.round(Math.sin(i / 3) * 3000));
  assert.ok(!isSilent(meanDb(speech)), `speech-level audio is not silent (${meanDb(speech).toFixed(1)} dB)`);
  assert.ok(!isSilent(null));
});

test("toEpisode: lines at sentence ends, long pauses or 16 words; words keep their exact timing", () => {
  const words = heard("You've shipped this bug a hundred times. Do you know why? Picture a checkout button on a slow network and a user", 18);
  const { lines, timing } = toEpisode(words, 9);
  assert.deepEqual(lines.slice(0, 2), ["You've shipped this bug a hundred times.", "Do you know why?"]);
  assert.equal(lines.length, 4, lines.join(" | ")); // the 1 s pause before "network" ends the third line (6+ words)
  assert.equal(lines[2], "Picture a checkout button on a slow");
  assert.equal(timing.words.length, words.length);
  assert.deepEqual(timing.words.map((w) => w.start), words.map((w) => Math.round(w.start * 1000) / 1000), "never re-timed");
  assert.equal(timing.lines[0]!.s, Math.round(words[0]!.start * 1000) / 1000);
  assert.equal(timing.lines[1]!.s, Math.round(words[7]!.start * 1000) / 1000);
  assert.ok(timing.duration >= Math.round((words.at(-1)?.end ?? 0) * 1000) / 1000);
  assert.ok(timing.words.every((w) => w.shown === w.text));
});

test("toEpisode: Devanagari sentence ends (।), at most 16 words a line, no lonely last word", () => {
  const hi = toEpisode(heard("नमस्ते दोस्तों। आज हम बात करेंगे।"), 4);
  assert.deepEqual(hi.lines, ["नमस्ते दोस्तों।", "आज हम बात करेंगे।"]);
  const long = toEpisode(heard(Array.from({ length: 17 }, (_, i) => `w${i}`).join(" ")), 10);
  assert.deepEqual(long.lines.map((l) => l.split(" ").length), [17], "the 17th word joins the line before");
  const long2 = toEpisode(heard(Array.from({ length: 20 }, (_, i) => `w${i}`).join(" ")), 10);
  assert.deepEqual(long2.lines.map((l) => l.split(" ").length), [16, 4]);
  assert.throws(() => toEpisode([], 3), /No words were heard/);
});

test("transcriptionCost: per minute", () => {
  assert.equal(transcriptionCost(90, 0.006), 0.009);
});

test("parseRecordArgs: the job's arguments, checked", () => {
  assert.deepEqual(parseRecordArgs(["--upload", "0123456789abcdef", "--lang", "hi", "--name", "My talk", "--style", "energetic"]), {
    upload: "0123456789abcdef",
    language: "hi",
    name: "My talk",
    style: "energetic",
  });
  assert.equal(parseRecordArgs(["--upload", "0123456789abcdef"]).language, "auto");
  assert.throws(() => parseRecordArgs(["--upload", "../../etc"]), /Usage: record/);
  assert.throws(() => parseRecordArgs(["--upload", "0123456789abcdef", "--lang", "fr"]), /--lang/);
});

test("attachPunctuation: words take the punctuation that follows them in the text", () => {
  const words = [{ word: "Hello", start: 0, end: 0.3 }, { word: "world", start: 0.4, end: 0.7 }, { word: "Why", start: 1, end: 1.2 }];
  assert.deepEqual(attachPunctuation(words, "Hello, world. Why?").map((w) => w.word), ["Hello,", "world.", "Why?"]);
  assert.deepEqual(attachPunctuation(words, "").map((w) => w.word), ["Hello", "world", "Why"]);
});

test("transcribe: sends the WAV with word timestamps and the language; reads words; advice on errors", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rec-tx-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const wav = join(dir, "v.wav");
  writeFileSync(wav, Buffer.concat([wavHeader(16000, 4), Buffer.alloc(4)]));
  let form: FormData | null = null;
  let auth = "";
  const fake = (async (_url: string, init: RequestInit) => {
    form = init.body as FormData;
    auth = (init.headers as Record<string, string>).authorization ?? "";
    return new Response(JSON.stringify({ text: "Hi there.", duration: 1.5, language: "english", words: [{ word: "Hi", start: 0.1, end: 0.3 }, { word: "there", start: 0.4, end: 0.8 }, { start: 1 }] }));
  }) as unknown as typeof fetch;
  const r = await transcribe(wav, { apiKey: "sk-test", model: "whisper-1", language: "hi", fetchImpl: fake });
  assert.deepEqual(r.words.map((w) => w.word), ["Hi", "there."]);
  assert.equal(r.duration, 1.5);
  assert.equal(auth, "Bearer sk-test");
  const f = form as unknown as FormData;
  assert.equal(f.get("model"), "whisper-1");
  assert.equal(f.get("language"), "hi");
  assert.deepEqual(f.getAll("timestamp_granularities[]"), ["word", "segment"]);
  await transcribe(wav, { apiKey: "k", model: "whisper-1", language: "auto", fetchImpl: fake });
  assert.equal((form as unknown as FormData).get("language"), null, "auto: no language sent");
  const refused = (async () => new Response(JSON.stringify({ error: { message: "bad key sk-test" } }), { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(transcribe(wav, { apiKey: "sk-test", model: "whisper-1", language: "en", fetchImpl: refused }), (e: Error) => /key was refused/.test(e.message) && !e.message.includes("sk-test"));
});

const PLAN: ScenePlan = { mood: "tense", scenes: [{ line: 0, scene: "BigText", cueWord: "bug", props: { text: "The bug" } }, { line: 1, scene: "Takeaway", cueWord: "why", props: { text: "Why?" } }] };

function project(t: TestContext, samples: Int16Array) {
  const root = mkdtempSync(join(tmpdir(), "rec-step-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(join(root, "app"));
  const id = "2026-12-10";
  const dir = join(store.dataDir, "recordings", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "source.mp4"), "fake");
  const state = store.runState(id);
  state.recording = { file: `recordings/${id}/source.mp4`, name: "Why bugs repeat", language: "en", bytes: 4, uploadedAt: "2026-12-10T00:00:00Z" };
  const calls: string[][] = [];
  const pcm = Buffer.from(samples.buffer);
  const exec = (async (cmd: string, args: string[]) => {
    calls.push([cmd, ...args]);
    if (cmd === "ffprobe") return JSON.stringify({ streams: [{ codec_type: "video" }, { codec_type: "audio" }], format: { duration: "6.2" } });
    writeFileSync(args.at(-1) as string, Buffer.concat([wavHeader(16000, pcm.length), pcm]));
    return "";
  }) as TranscribeDeps["exec"];
  const words = heard("You shipped this bug again. Do you know why?");
  let sent = "";
  const tx = (async (file: string) => {
    sent = file;
    return { text: "", words, duration: 4.2, language: "english" };
  }) as TranscribeDeps["transcribe"];
  return { store, state, dir, calls, exec, tx, sent: () => sent, root };
}

const speech = () => Int16Array.from({ length: 16000 }, (_, i) => Math.round(Math.sin(i / 3) * 4000));

test("transcribe step: checks the media, extracts the voice, transcribes, writes the script and timing", async (t) => {
  const p = project(t, speech());
  await transcribeStep(p.state, { store: p.store, exec: p.exec, transcribe: p.tx, env: { OPENAI_API_KEY: "sk" } });
  assert.equal(p.calls[0]?.[0], "ffprobe");
  assert.deepEqual(p.calls.slice(1).map((c) => c.at(-1)), [join(p.dir, "voice-16k.wav"), join(p.dir, "voice.wav")]);
  assert.ok(p.calls[1]!.includes("16000") && p.calls[2]!.includes("44100"));
  assert.equal(p.sent(), join(p.dir, "voice-16k.wav"));
  assert.deepEqual(p.state.script, { slug: "why-bugs-repeat", title: "Why bugs repeat", lines: ["You shipped this bug again.", "Do you know why?"] });
  const tr = p.state.transcript as { voice: string; timing: { words: unknown[] } };
  assert.equal(tr.voice, "recordings/2026-12-10/voice.wav", "relative to the data folder");
  assert.equal(tr.timing.words.length, 9);
  assert.equal((p.state.factcheck as { pass: boolean }).pass, true);
  const cost = p.state.costs.at(-1) as { step: string; usd: number; model?: string };
  assert.equal(cost.step, "transcribe");
  assert.equal(cost.model, "whisper-1");
  assert.ok(cost.usd > 0);
});

test("transcribe step: refuses a silent recording and a missing key, with advice", async (t) => {
  const silent = project(t, new Int16Array(16000));
  await assert.rejects(transcribeStep(silent.state, { store: silent.store, exec: silent.exec, transcribe: silent.tx, env: { OPENAI_API_KEY: "sk" } }), /silent/);
  const nokey = project(t, speech());
  await assert.rejects(transcribeStep(nokey.state, { store: nokey.store, exec: nokey.exec, transcribe: nokey.tx, env: {} }), /add your OpenAI API key/);
  const none = createStore(join(nokey.root, "other")).runState("2026-12-11");
  await assert.rejects(transcribeStep(none, { store: nokey.store, exec: nokey.exec, transcribe: nokey.tx, env: {} }), /no recording/);
});

test("video step on a recording: the creator's voice and timing, no generated voice", async (t) => {
  const p = project(t, speech());
  await transcribeStep(p.state, { store: p.store, exec: p.exec, transcribe: p.tx, env: { OPENAI_API_KEY: "sk" } });
  const videoDir = join(p.root, "video");
  mkdirSync(join(videoDir, "public", "music", "tense"), { recursive: true });
  writeFileSync(join(videoDir, "PRODUCTION-GUIDE.md"), "# Guide");
  const execs: string[] = [];
  const exec = (async (cmd: string, args: string[]) => {
    execs.push([cmd, ...args].join(" "));
    return JSON.stringify({ sheet: join(videoDir, "out", "review", "e01.jpg"), tiles: 36, seconds: 4 });
  }) as VideoDeps["exec"];
  const fakeAsk = (async (_p: string, schema: { parse(v: unknown): unknown }) => ({ data: schema.parse(PLAN), usage: { usd: 0.01, ms: 5 } })) as typeof ask;
  await videoStep(p.state, { store: { ...p.store, cfg }, ask: fakeAsk, exec, videoDir });
  assert.ok(!execs.some((e) => e.includes("voice.py")), "no voice is generated");
  const id = p.state.episode as string;
  assert.ok(existsSync(join(videoDir, "public", "voice", `${id}.wav`)), "the recorded voice is the episode's voice");
  const timing = JSON.parse(readFileSync(join(videoDir, "src", "timing", `${id}.json`), "utf8")) as { words: unknown[] };
  assert.equal(timing.words.length, 9);
  assert.equal((p.state.video as { duration: number }).duration, (p.state.transcript as { timing: { duration: number } }).timing.duration);
  assert.equal(recordedVoice(createStore(join(p.root, "x")).runState("2026-12-12"), p.store.dataDir), null, "a normal run has no recorded voice");
});
