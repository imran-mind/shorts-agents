// Paths and commands for the video engine in video/ (Remotion + the Kokoro venv).
import { join } from "node:path";
import { CLONE, CLONE_KEYS, isCloneProvider, SARVAM_DEFAULT, type CloneProvider, type FishModelId, type VoiceEngineId } from "./voices.ts";
import { cloneFor, type CloneLanguageCode } from "./clonescripts.ts";
import { features, pick, type Features } from "./features.ts";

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
  clones?: Partial<Record<CloneProvider, Partial<Record<CloneLanguageCode, { id: string }>>>>;
  /** S18.6: the Sarvam voice per language: a built-in voice, or "clone". */
  sarvamVoice?: string;
  sarvamHinglishVoice?: string;
}

/**
 * voice.py's arguments for the configured voice.
 * - google: needs GOOGLE_TTS_API_KEY.
 * - fish (E18): the user's cloned voice; needs its key and a clone in `clones`.
 * - sarvam: needs its key; a built-in voice (S18.6) needs nothing more, "clone" needs a clone in `clones`.
 * Without what an engine needs, the episode is voiced with Kokoro (`kokoroVoice`) and `note` says what to do.
 */
export function voiceArgs(
  episode: string,
  saved: VoiceConfig,
  env: Record<string, string | undefined>,
  language: "english" | "hinglish" = "english",
  f: Features = features(),
): { args: string[]; note?: string; clone?: { language: CloneLanguageCode; fallback: boolean } } {
  // E21: only an enabled voice provider and model speak; a turned-off one uses the config's default, with a note.
  const r = pick("voice", saved.engine, saved.engine === "fish" ? saved.fishModel : undefined, f);
  const v: VoiceConfig = { ...saved, engine: r.provider as VoiceEngineId, ...(r.provider === "fish" ? { fishModel: r.model as FishModelId } : {}) };
  const out = speak(episode, v, env, language);
  if (r.provider === saved.engine) return out;
  const moved = `the ${saved.engine} voice is turned off on this site, so ${r.provider} was used`;
  return { ...out, note: out.note ? `${moved}; ${out.note}` : moved };
}

function speak(
  episode: string,
  v: VoiceConfig,
  env: Record<string, string | undefined>,
  language: "english" | "hinglish",
): { args: string[]; note?: string; clone?: { language: CloneLanguageCode; fallback: boolean } } {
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
    const clone = cloneFor(v.clones?.[v.engine], language); // issue #87: the clone read in the video's language
    if (!env[key]) return kokoro(`no ${label} key (Profile → Audio settings)`);
    const lang = ["--lang", language === "hinglish" ? "hi-IN" : "en-IN"];
    const sarvam = v.engine === "sarvam" ? ((language === "hinglish" ? v.sarvamHinglishVoice : v.sarvamVoice) ?? SARVAM_DEFAULT[language]) : CLONE;
    if (sarvam !== CLONE) return { args: [...base, "--engine", "sarvam", "--voice", sarvam, ...lang] };
    if (!clone) return kokoro(`no cloned voice at ${label} yet (Profile → Audio settings → record your voice)`);
    const used = { clone: { language: clone.language, fallback: clone.fallback } };
    const other = clone.fallback ? { ...used, note: `no ${language === "hinglish" ? "Hindi" : "English"} voice clone yet, so your ${clone.language === "hi-IN" ? "Hindi" : "English"} one voiced it: create a ${language === "hinglish" ? "Hindi" : "English"} voice clone for better narration (Profile → Audio settings)` } : used;
    if (v.engine === "fish") return { args: [...base, "--engine", "fish", "--voice", clone.id, "--model", v.fishModel ?? "s3-pro-free", ...lang], ...other };
    return { args: [...base, "--engine", "sarvam", "--voice", clone.id, "--clone", ...lang], ...other };
  }
  return { args: [...base, "--voice", v.kokoroVoice] };
}
