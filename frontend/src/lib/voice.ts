// Audio settings (E18): what each voice engine needs, and the one line that says which voice the videos use now.
import type { CloneProvider, Connections, UserKeyName } from "@contract";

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

/** Which voice new videos really get, with the engine, its key and the clone as they are now: `short` for a status pill, `text` with what's missing. */
export function voiceNow(engine: string, c: Connections, clones: Partial<Record<CloneProvider, { at: string }>>): { on: boolean; short: string; text: string } {
  const e = isEngine(engine) ? ENGINE_NEEDS[engine] : ENGINE_NEEDS.kokoro;
  const kokoro = (why: string) => ({ on: false, short: "Free Kokoro voice", text: why ? `Free Kokoro voice: ${why}` : "Free Kokoro voice" });
  if (!e.key) return kokoro("");
  if (!c[e.key.conn]) return kokoro(`add your ${e.name} key`);
  if (e.clone && !clones[e.clone]) return kokoro(`record your voice for ${e.name}`);
  return e.clone ? { on: true, short: "Your own voice", text: `Your own voice (${e.name})` } : { on: true, short: "Google voice", text: "Google voice" };
}

/** Whether a recording can be sent: long enough, not too long, and consent given. */
export function canClone(seconds: number, consent: boolean, limits: { min: number; max: number }): string | null {
  if (!consent) return "Tick the box to confirm it's your own voice";
  if (seconds < limits.min) return `Keep reading: at least ${limits.min} seconds (now ${Math.floor(seconds)})`;
  if (seconds > limits.max) return `Too long: at most ${limits.max} seconds`;
  return null;
}
