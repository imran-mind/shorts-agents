// Audio settings (E18): what each voice engine needs, and the one line that says which voice the videos use now.
import type { CloneLanguage, CloneLanguageCode, CloneProvider, Connections, UserKeyName } from "@contract";

export type EngineId = "kokoro" | "google" | "fish" | "sarvam";

export interface EngineNeeds {
  /** The key the engine needs (none for Kokoro). */
  key: { name: UserKeyName; label: string; ph: string; conn: keyof Connections } | null;
  /** Fish and Sarvam speak with the user's cloned voice. */
  clone: CloneProvider | null;
  name: string;
}

export const ENGINE_NEEDS: Record<EngineId, EngineNeeds> = {
  kokoro: { key: null, clone: null, name: "Kokoro" },
  google: { key: { name: "GOOGLE_TTS_API_KEY", label: "Google Text-to-Speech API key", ph: "AIza…", conn: "googleVoice" }, clone: null, name: "Google" },
  fish: { key: { name: "FISH_AUDIO_API_KEY", label: "Fish Audio API key", ph: "Paste your Fish Audio key", conn: "fishVoice" }, clone: "fish", name: "Fish Audio" },
  sarvam: { key: { name: "SARVAM_API_KEY", label: "Sarvam API key", ph: "Paste your Sarvam key", conn: "sarvamVoice" }, clone: "sarvam", name: "Sarvam" },
};

export const isEngine = (v: string): v is EngineId => v in ENGINE_NEEDS;

/**
 * Which voice new videos really get, with the engine, its key and the clone as they are now: `short` for a status pill,
 * `text` with what's missing. `sarvam` is the chosen Sarvam voice for the video language (S18.6): a built-in voice
 * needs only the key; "clone" (or none given) needs the clone too.
 */
export function voiceNow(
  engine: string,
  c: Connections,
  clones: Partial<Record<CloneProvider, { at: string }>>,
  sarvam: string = CLONE,
): { on: boolean; short: string; text: string } {
  const e = isEngine(engine) ? ENGINE_NEEDS[engine] : ENGINE_NEEDS.kokoro;
  const kokoro = (why: string) => ({ on: false, short: "Free Kokoro voice", text: why ? `Free Kokoro voice: ${why}` : "Free Kokoro voice" });
  if (!e.key) return kokoro("");
  if (!c[e.key.conn]) return kokoro(`add your ${e.name} key`);
  if (engine === "sarvam" && sarvam !== CLONE) return { on: true, short: "Sarvam voice", text: `Sarvam voice ${sarvamLabel(sarvam)}` };
  if (e.clone && !clones[e.clone]) return kokoro(`record your voice for ${e.name}`);
  return e.clone ? { on: true, short: "Your own voice", text: `Your own voice (${e.name})` } : { on: true, short: "Google voice", text: "Google voice" };
}

/** S18.6: the choice that means "my cloned voice". */
export const CLONE = "clone";

/** "shubh_en_narration" → "Shubh · narration"; "simran_enhi_banking_expressive" → "Simran · banking expressive". */
export function sarvamLabel(id: string): string {
  if (id === CLONE) return "Your cloned voice";
  const [name = id, , ...style] = id.split("_");
  const who = name.charAt(0).toUpperCase() + name.slice(1);
  return style.length ? `${who} · ${style.join(" ")}` : who;
}

/** The Sarvam dropdown's groups for a video language: Hinglish puts the Hindi–English mixed voices before the Hindi ones. */
export function sarvamGroups(language: "english" | "hinglish", ids: readonly string[]): { label: string; ids: string[] }[] {
  const byName = (a: string, b: string) => sarvamLabel(a).localeCompare(sarvamLabel(b));
  if (language === "english") return [{ label: "Sarvam voices · English (India)", ids: [...ids].sort(byName) }];
  return [
    { label: "Sarvam voices · Hindi–English mix", ids: ids.filter((v) => v.includes("_enhi_")).sort(byName) },
    { label: "Sarvam voices · Hindi", ids: ids.filter((v) => v.includes("_hi_")).sort(byName) },
  ].filter((g) => g.ids.length);
}

/** The Sarvam voice chosen for the profile's video language. */
export const sarvamChoice = (p: { language: string; sarvamVoice: string; sarvamHinglishVoice: string }): string =>
  p.language === "hinglish" ? p.sarvamHinglishVoice : p.sarvamVoice;

/**
 * S18.7: the recording language and its paragraph for a video language: Hindi (Devanagari) for Hinglish channels,
 * English otherwise; the first language when that one isn't offered. S18.8 lets the user pick it.
 */
export function recordingLanguage(langs: readonly CloneLanguage[], videoLanguage: string): CloneLanguage | undefined {
  const want: CloneLanguageCode = videoLanguage === "hinglish" ? "hi-IN" : "en-IN";
  return langs.find((l) => l.code === want) ?? langs[0];
}

/** Whether a recording can be sent: long enough, not too long, and consent given. */
export function canClone(seconds: number, consent: boolean, limits: { min: number; max: number }): string | null {
  if (!consent) return "Tick the box to confirm it's your own voice";
  if (seconds < limits.min) return `Keep reading: at least ${limits.min} seconds (now ${Math.floor(seconds)})`;
  if (seconds > limits.max) return `Too long: at most ${limits.max} seconds`;
  return null;
}
