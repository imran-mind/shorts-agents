// Paths and commands for the video engine in video/ (Remotion + the Kokoro venv).
import { join } from "node:path";
import { CLONE_KEYS, isCloneProvider, type CloneProvider, type FishModelId, type VoiceEngineId } from "./voices.ts";

/** The venv's Python: Scripts\python.exe on Windows, bin/python elsewhere. */
export const venvPython = (videoDir: string, platform: NodeJS.Platform = process.platform) =>
  platform === "win32" ? join(videoDir, "tts", ".venv", "Scripts", "python.exe") : join(videoDir, "tts", ".venv", "bin", "python");

export interface VoiceConfig {
  engine: VoiceEngineId;
  voice: string;
  kokoroVoice: string;
  hinglishVoice: string;
  /** E18: the Fish Audio model, and the user's cloned voices (provider → id). */
  fishModel?: FishModelId;
  clones?: Partial<Record<CloneProvider, { id: string }>>;
}

/**
 * voice.py's arguments for the configured voice.
 * - google: needs GOOGLE_TTS_API_KEY.
 * - fish / sarvam (E18): the user's cloned voice; need the provider's key and a clone in `clones`.
 * Without what an engine needs, the episode is voiced with Kokoro (`kokoroVoice`) and `note` says what to do.
 */
export function voiceArgs(
  episode: string,
  v: VoiceConfig,
  env: Record<string, string | undefined>,
  language: "english" | "hinglish" = "english",
): { args: string[]; note?: string } {
  const base = ["tts/voice.py", episode];
  const kokoro = (note: string) => ({ args: [...base, "--voice", v.kokoroVoice], note: `${note}, so the free Kokoro voice ${v.kokoroVoice} voiced it` });
  if (v.engine === "google") {
    const google = language === "hinglish" ? v.hinglishVoice : v.voice;
    if (env.GOOGLE_TTS_API_KEY) return { args: [...base, "--engine", "google", "--voice", google] };
    const fallback = kokoro("no Google voice key (Profile → Audio settings)");
    return { ...fallback, note: `${fallback.note} instead of ${google}` };
  }
  if (isCloneProvider(v.engine)) {
    const { key, label } = CLONE_KEYS[v.engine];
    const clone = v.clones?.[v.engine];
    if (!env[key]) return kokoro(`no ${label} key (Profile → Audio settings)`);
    if (!clone) return kokoro(`no cloned voice at ${label} yet (Profile → Audio settings → record your voice)`);
    const lang = ["--lang", language === "hinglish" ? "hi-IN" : "en-IN"];
    if (v.engine === "fish") return { args: [...base, "--engine", "fish", "--voice", clone.id, "--model", v.fishModel ?? "s3-pro-free", ...lang] };
    return { args: [...base, "--engine", "sarvam", "--voice", clone.id, ...lang] };
  }
  return { args: [...base, "--voice", v.kokoroVoice] };
}
