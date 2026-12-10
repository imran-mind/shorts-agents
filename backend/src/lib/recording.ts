// E32 (issue #16): Recording Studio's pure logic: upload limits, the media check (ffprobe's answer), the silence
// check, and the transcript (Whisper's words) turned into the episode's script lines and word timing, the same
// shape voice.py writes, so the video engine animates the creator's own voice like any other episode.
import type { Timing } from "../../video/src/types.ts";

export const RECORDING_LANGUAGES = ["en", "hi", "auto"] as const;
export type RecordingLanguage = (typeof RECORDING_LANGUAGES)[number];

/** File types the upload takes (by its Content-Type), and the file extension each is saved as. */
export const RECORDING_TYPES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/webm": "webm",
};

/** What a project carries on its run (`run.recording`). The file stays in the user's data folder, never public. */
export type RecordingInfo = {
  /** The upload's path inside the user's data folder (recordings/<runId>/source.<ext>). */
  file: string;
  /** What the creator called it (the file's name without extension, or what they typed). */
  name: string;
  language: RecordingLanguage;
  /** Bytes uploaded. */
  bytes: number;
  uploadedAt: string;
};

/** The upload's limits: size and length (the transcription takes files up to 25 MB, so audio is sent as mono 16 kHz). */
export function recordingLimits(env: Record<string, string | undefined> = process.env): { maxMb: number; maxMinutes: number } {
  const num = (v: string | undefined, d: number) => {
    const n = Number.parseFloat(v ?? "");
    return Number.isFinite(n) && n > 0 ? n : d;
  };
  return { maxMb: num(env.RECORDING_MAX_MB, 200), maxMinutes: Math.min(12, num(env.RECORDING_MAX_MINUTES, 10)) };
}

/** A name a creator can recognise, from the file name: no path, no extension, 60 characters at most. */
export function projectName(raw: string | null | undefined): string {
  const base = String(raw ?? "").split(/[\\/]/).pop() ?? "";
  const name = base.replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
  return name || "My recording";
}

/** ffprobe -show_streams -show_format -of json, the parts we read. */
type Probe = { streams?: { codec_type?: string; codec_name?: string }[]; format?: { duration?: string; format_name?: string } };

/** The media check after upload: a readable file with an audio track, within the length limit. Throws advice. */
export function checkProbe(probe: Probe, maxMinutes: number): { seconds: number; hasVideo: boolean } {
  const streams = probe.streams ?? [];
  if (!probe.format || !streams.length) throw new Error("This file couldn't be read as audio or video. Try an MP4, MOV, WebM, M4A, MP3 or WAV file");
  if (!streams.some((s) => s.codec_type === "audio")) throw new Error("This recording has no sound track. Upload a recording with your voice in it");
  const seconds = Number.parseFloat(probe.format.duration ?? "");
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error("This recording's length couldn't be read. Try exporting it again as MP4 or M4A");
  if (seconds < 5) throw new Error("This recording is shorter than 5 seconds. Record a little more");
  if (seconds > maxMinutes * 60 + 1) throw new Error(`This recording is ${Math.round(seconds / 6) / 10} minutes long; the limit is ${maxMinutes} minutes. Trim it and upload again`);
  return { seconds, hasVideo: streams.some((s) => s.codec_type === "video") };
}

/** ffmpeg's volumedetect output → the mean volume in dB (null when it isn't in the output). */
export function meanVolume(stderr: string): number | null {
  const m = /mean_volume:\s*(-?[\d.]+|-inf) dB/.exec(stderr);
  if (!m) return null;
  return m[1] === "-inf" ? -Infinity : Number.parseFloat(m[1] as string);
}

/** Silent: no voice to animate. Speech sits around -20 to -30 dB mean; room noise below -55 dB. */
export const isSilent = (db: number | null) => db !== null && db < -55;

/** A word with timing as the transcription returns it. */
export type HeardWord = { word: string; start: number; end: number };

/** The transcription's cost: billed per minute of audio. */
export const transcriptionCost = (seconds: number, pricePerMinute: number) => Math.round((seconds / 60) * pricePerMinute * 1e6) / 1e6;

const ENDS = /[.!?।]["')\]]?$/;

/**
 * The transcript as episode lines and word timing. A line ends at a sentence's end (., !, ?, or the Devanagari ।),
 * or at a pause of 0.7 s or more once it has 6 words, or at 16 words, so each line is one scene of about 2–6 s. Words
 * keep the creator's exact timing (never re-timed: the voice is theirs), and a line spans its first to last word.
 */
export function toEpisode(words: HeardWord[], duration: number): { lines: string[]; timing: Timing } {
  const clean = words
    .map((w) => ({ word: w.word.trim(), start: Math.max(0, w.start), end: Math.max(w.start, w.end) }))
    .filter((w) => w.word.length > 0)
    .sort((a, b) => a.start - b.start);
  if (!clean.length) throw new Error("No words were heard in this recording. Is the voice loud and clear?");
  const groups: (typeof clean)[] = [];
  let cur: typeof clean = [];
  clean.forEach((w, i) => {
    cur.push(w);
    const next = clean[i + 1];
    const pause = next ? next.start - w.end : Infinity;
    if (!next || ENDS.test(w.word) || cur.length >= 16 || (cur.length >= 6 && pause >= 0.7)) {
      groups.push(cur);
      cur = [];
    }
  });
  // A lonely last word joins the line before it.
  if (groups.length >= 2 && (groups.at(-1)?.length ?? 0) === 1) {
    const tail = groups.pop() as typeof clean;
    groups.at(-1)?.push(...tail);
  }
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const timing: Timing = { words: [], lines: [], duration: round(Math.max(duration, clean.at(-1)?.end ?? 0)) };
  const lines = groups.map((g, line) => {
    for (const w of g) timing.words.push({ text: w.word, shown: w.word, start: round(w.start), end: round(w.end), line });
    timing.lines.push({ s: round(g[0]?.start ?? 0), e: round(g.at(-1)?.end ?? 0) });
    return g.map((w) => w.word).join(" ");
  });
  return { lines, timing };
}

/** A kebab-case slug of 2–3 words from the project's name (episode slugs are kebab-case, 2–3 words). */
export function slugOf(name: string): string {
  const words = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 3);
  return words.length >= 2 ? words.join("-") : [...words, "recording"].slice(0, 2).join("-") || "my-recording";
}

/** An upload's folder name under recordings/incoming/ (random hex from the API). */
export const UPLOAD_ID = /^[a-f0-9]{16}$/;

export type RecordArgs = { upload: string; language: RecordingLanguage; name: string; layout?: string; style?: string };

/** `record --upload <id> [--lang en|hi|auto] [--name "…"] [--layout reel|desktop] [--style <editing style>]`. */
export function parseRecordArgs(args: string[]): RecordArgs {
  const get = (flag: string) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const upload = get("--upload") ?? "";
  if (!UPLOAD_ID.test(upload)) throw new Error('Usage: record --upload <id> [--lang en|hi|auto] [--name "My talk"] [--layout reel|desktop] [--style clean]');
  const lang = get("--lang") ?? "auto";
  if (!(RECORDING_LANGUAGES as readonly string[]).includes(lang)) throw new Error(`--lang is one of ${RECORDING_LANGUAGES.join(", ")}`);
  const layout = get("--layout");
  const style = get("--style");
  return { upload, language: lang as RecordingLanguage, name: projectName(get("--name")), ...(layout ? { layout } : {}), ...(style ? { style } : {}) };
}
