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
  clones: Partial<Record<CloneProvider, Partial<Record<CloneLanguageCode, { at: string }>>>>,
  sarvam: string = CLONE,
): { on: boolean; short: string; text: string } {
  const e = isEngine(engine) ? ENGINE_NEEDS[engine] : ENGINE_NEEDS.kokoro;
  const kokoro = (why: string) => ({ on: false, short: "Free Kokoro voice", text: why ? `Free Kokoro voice: ${why}` : "Free Kokoro voice" });
  if (!e.key) return kokoro("");
  if (!c[e.key.conn]) return kokoro(`add your ${e.name} key`);
  if (engine === "sarvam" && sarvam !== CLONE) return { on: true, short: "Sarvam voice", text: `Sarvam voice ${sarvamLabel(sarvam)}` };
  if (e.clone && !hasClone(clones[e.clone])) return kokoro(`record your voice for ${e.name}`);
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

/** Issue #87: whether a provider has any cloned voice (one per language). */
export const hasClone = (c: Partial<Record<CloneLanguageCode, unknown>> | undefined): boolean => !!c && Object.values(c).some(Boolean);

/** The recording language a video language suggests: Hindi (Devanagari) for Hinglish channels, English otherwise. */
export const suggestedCloneLanguage = (videoLanguage: string): CloneLanguageCode => (videoLanguage === "hinglish" ? "hi-IN" : "en-IN");

/**
 * Issue #87: the narration language the clone screen opens on: the user's last pick (this browser), else the language
 * of this provider's clone (when it has one), else the one the channel's video language suggests, else the first offered.
 */
export function defaultCloneLanguage(
  langs: readonly CloneLanguage[],
  videoLanguage: string,
  clones: Partial<Record<CloneLanguageCode, unknown>> | undefined,
  last: string | null,
): CloneLanguageCode | undefined {
  const offered = (c: string | null | undefined): c is CloneLanguageCode => !!c && langs.some((l) => l.code === c);
  if (offered(last)) return last;
  const want = suggestedCloneLanguage(videoLanguage);
  const has = langs.filter((l) => clones?.[l.code]);
  if (has.length === 1) return has[0]!.code;
  if (offered(want)) return want;
  return langs[0]?.code;
}

/** "about 40 seconds" / "about 1 min 5 s" from a reading time in seconds. */
export const readingTime = (s: number): string => (s < 60 ? `about ${s} seconds` : `about ${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`);

/**
 * Whether a recording can be sent: long enough, not too long, and consent given. Issue #87: a recording read in another
 * language than the one picked now (`recordedIn`) can't be sent.
 */
export function canClone(seconds: number, consent: boolean, limits: { min: number; max: number }, recordedIn?: { label: string } | null, picked?: { label: string }): string | null {
  if (recordedIn && picked && recordedIn.label !== picked.label) return `Your recording is in ${recordedIn.label}: record again using the ${picked.label} script`;
  if (!consent) return "Tick the box to confirm it's your own voice";
  if (seconds < limits.min) return `Keep reading: at least ${limits.min} seconds (now ${Math.floor(seconds)})`;
  if (seconds > limits.max) return `Too long: at most ${limits.max} seconds`;
  return null;
}

/**
 * Issue #104: the "Now:" line of the simple Audio settings (no voice picker), in plain words with no provider names.
 * `engine` is the voice the videos really use (the site's default, or the owner's override).
 */
export function simpleVoiceNow(
  engine: string,
  c: Connections,
  clones: Partial<Record<CloneProvider, Partial<Record<CloneLanguageCode, { at: string }>>>>,
): { on: boolean; text: string } {
  const e = isEngine(engine) ? ENGINE_NEEDS[engine] : ENGINE_NEEDS.kokoro;
  if (e.clone && e.key && c[e.key.conn] && hasClone(clones[e.clone])) return { on: true, text: "Your own voice" };
  if (e.clone) return { on: false, text: "A free standard voice, until you record your voice below" };
  return { on: !!e.key && !!c[e.key.conn], text: e.key && c[e.key.conn] ? "A voice chosen for your account" : "A free standard voice" };
}
