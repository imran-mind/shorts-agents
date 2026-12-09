// Voice samples (S18.6): one short sentence in a chosen voice, so a user can hear it before picking it.
// Google, Fish Audio (the user's clone) and Sarvam (a built-in voice or the clone), each on the user's own key.
// The audio comes back as a WAV in memory; nothing is written to disk. Errors are advice and never contain the key.
import { reason } from "./voiceclone.ts";
import { PREVIEW_LINES, SARVAM_MODEL, type FishModelId } from "./voices.ts";
import { wavHeader } from "./wav.ts";

export type PreviewEngine = "google" | "fish" | "sarvam";
export interface PreviewOptions {
  engine: PreviewEngine;
  /** Google: a voice name. Sarvam: a built-in voice id or the clone's id. Fish: the clone's id. */
  voice: string;
  /** Sarvam: `voice` is the user's cloned voice. */
  clone?: boolean;
  language: "english" | "hinglish";
  key: string;
  fishModel?: FishModelId;
  fetch?: typeof fetch;
}

const RATE = 24_000;
const TIMEOUT_MS = 30_000;
const NAME: Record<PreviewEngine, string> = { google: "Google", fish: "Fish Audio", sarvam: "Sarvam" };

async function failure(e: PreviewEngine, res: Response): Promise<Error> {
  const name = NAME[e];
  const why = await reason(res);
  if (res.status === 401 || res.status === 403) return new Error(`${name} refused the key: check it in Profile → Audio settings`);
  if (res.status === 402) return new Error(`${name} says the account has no credit left`);
  if (res.status === 429) return new Error(`${name} is busy (too many requests): try again in a minute`);
  return new Error(`${name} couldn't make the sample (HTTP ${res.status})${why ? `: ${why}` : ""}`);
}

const b64 = (s: unknown): Uint8Array | null => (typeof s === "string" && s ? new Uint8Array(Buffer.from(s, "base64")) : null);

/** LINEAR16 from Google may come with or without a WAV header: always return a WAV. */
function asWav(pcm: Uint8Array): Uint8Array {
  if (pcm.length >= 12 && Buffer.from(pcm.subarray(0, 4)).toString("latin1") === "RIFF") return pcm;
  const out = new Uint8Array(44 + pcm.length);
  out.set(wavHeader(RATE, pcm.length), 0);
  out.set(pcm, 44);
  return out;
}

/** One sentence in the chosen voice, as WAV bytes. */
export async function previewVoice(o: PreviewOptions): Promise<Uint8Array> {
  const f = o.fetch ?? fetch;
  const text = PREVIEW_LINES[o.language];
  const lang = o.language === "hinglish" ? "hi-IN" : "en-IN";
  const json = { "content-type": "application/json" };
  let url: string;
  let init: RequestInit;
  if (o.engine === "google") {
    url = `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(o.key)}`;
    init = {
      method: "POST",
      headers: json,
      body: JSON.stringify({ input: { text }, voice: { languageCode: o.voice.slice(0, 5), name: o.voice }, audioConfig: { audioEncoding: "LINEAR16", sampleRateHertz: RATE } }),
    };
  } else if (o.engine === "fish") {
    url = "https://api.fish.audio/v1/tts";
    init = {
      method: "POST",
      headers: { ...json, authorization: `Bearer ${o.key}`, model: o.fishModel ?? "s3-pro-free" },
      body: JSON.stringify({ text, reference_id: o.voice, format: "wav", sample_rate: RATE, latency: "normal" }),
    };
  } else if (o.clone) {
    url = "https://api.sarvam.ai/voices/clone";
    init = { method: "POST", headers: { ...json, "api-subscription-key": o.key }, body: JSON.stringify({ voice_id: o.voice, text, language_code: lang }) };
  } else {
    url = "https://api.sarvam.ai/text-to-speech";
    init = {
      method: "POST",
      headers: { ...json, "api-subscription-key": o.key },
      body: JSON.stringify({ text, language_code: lang, model: SARVAM_MODEL, speaker: o.voice, speech_sample_rate: RATE, output_audio_codec: "wav" }),
    };
  }
  let res: Response;
  try {
    res = await f(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Error(`${NAME[o.engine]} didn't answer: check the connection and try again`);
  }
  if (!res.ok) throw await failure(o.engine, res);
  const type = res.headers.get("content-type") ?? "";
  if (o.engine === "fish" && !type.includes("json")) return new Uint8Array(await res.arrayBuffer());
  const j = (await res.json().catch(() => ({}))) as { audioContent?: unknown; audios?: unknown[]; audio?: unknown; audio_b64?: unknown };
  const audio = o.engine === "google" ? b64(j.audioContent) : b64(j.audio_b64 ?? j.audio ?? j.audios?.[0]);
  if (!audio) throw new Error(`${NAME[o.engine]} sent no audio for the sample`);
  return o.engine === "google" ? asWav(audio) : audio;
}
