// E32 (issue #16): the first step of a Recording Studio video. Checks the upload (a readable file with a sound track,
// within the length limit, not silent), extracts the creator's voice (16 kHz for the transcription, 44.1 kHz for the
// video), transcribes it with word timestamps and turns it into the run's script lines and word timing. The video
// step then plans scenes for those lines and animates them over the creator's own voice (no voice is generated).
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { features } from "../lib/features.ts";
import { checkProbe, isSilent, recordingLimits, slugOf, toEpisode, transcriptionCost, type RecordingInfo } from "../lib/recording.ts";
import { store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { transcribe as defaultTranscribe } from "../lib/transcribe.ts";
import { readWav } from "../lib/wav.ts";
import { exec as defaultExec } from "./video.ts";

export interface TranscribeDeps {
  store: Pick<Store, "dataDir">;
  exec: typeof defaultExec;
  transcribe: typeof defaultTranscribe;
  env?: Record<string, string | undefined>;
}

/** Mean loudness of 16-bit mono PCM samples, in dB below full scale (-Infinity for digital silence). */
export function meanDb(samples: Int16Array): number {
  if (!samples.length) return -Infinity;
  let sum = 0;
  for (const s of samples) sum += s * s;
  const rms = Math.sqrt(sum / samples.length) / 32768;
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
}

/** Where the step keeps a project's files, inside the user's data folder (never public, deleted with the video). */
export const recordingDir = (dataDir: string, runId: string) => join(dataDir, "recordings", runId);

export async function run(state: Run, deps: TranscribeDeps = { store: defaultStore, exec: defaultExec, transcribe: defaultTranscribe }): Promise<void> {
  const info = state.recording as RecordingInfo | undefined;
  if (!info?.file) throw new Error("This run has no recording: upload one in Recording Studio");
  const env = deps.env ?? process.env;
  const src = join(deps.store.dataDir, info.file);
  const dir = dirname(src);
  mkdirSync(dir, { recursive: true });

  // 1. The media check.
  const probe = JSON.parse(await deps.exec("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", src], dir)) as Parameters<typeof checkProbe>[0];
  const { seconds, hasVideo } = checkProbe(probe, recordingLimits(env).maxMinutes);
  state.note(`transcribe: ${info.name}, ${seconds.toFixed(1)} s ${hasVideo ? "video" : "audio"}`);

  // 2. The voice: mono 16 kHz for the transcription (about 1.9 MB a minute), 44.1 kHz for the video's sound.
  const small = join(dir, "voice-16k.wav");
  const full = join(dir, "voice.wav");
  await deps.exec("ffmpeg", ["-y", "-v", "error", "-i", src, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", small], dir);
  await deps.exec("ffmpeg", ["-y", "-v", "error", "-i", src, "-vn", "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", full], dir);
  const buf = readFileSync(small);
  const wav = readWav(buf);
  // Even byte offset in a fresh copy, so the samples can be read as 16-bit integers.
  const pcm = Uint8Array.prototype.slice.call(buf, wav.dataOffset, wav.dataOffset + wav.dataBytes - (wav.dataBytes % 2)); // a copy (Buffer#slice is a view)
  const db = meanDb(new Int16Array(pcm.buffer, 0, pcm.byteLength / 2));
  if (isSilent(db)) throw new Error("This recording is silent (or nearly). Check the microphone and upload it again");

  // 3. Words with timing.
  const t = features().audio.transcribe;
  const apiKey = env[t.apiKeyEnv];
  if (!apiKey) throw new Error(`Recording Studio transcribes with OpenAI: add your OpenAI API key in Profile → Connections (${t.apiKeyEnv})`);
  const started = Date.now();
  const heard = await deps.transcribe(small, { apiKey, model: t.model, language: info.language });
  const usd = transcriptionCost(heard.duration || seconds, t.pricePerMinute);
  state.addCost(usd, Date.now() - started, "transcribe", { provider: "openai", model: t.model });

  // 4. The episode's lines and timing, exactly as spoken (the creator's words are never rewritten).
  const { lines, timing } = toEpisode(heard.words, seconds);
  state.script = { slug: slugOf(info.name), title: info.name, lines };
  state.transcript = { language: heard.language, voice: join(dirname(info.file), "voice.wav"), timing }; // relative to the data folder
  // The creator's own words: there is nothing of ours to fact-check, and the video step needs this to go on.
  state.factcheck = { pass: true, recording: true, claims: [] };
  state.note(`transcribe: ${lines.length} lines, ${timing.words.length} words (${heard.language}), $${usd.toFixed(4)}`);
}
