// Paths and commands for the video engine in video/ (Remotion + the Kokoro venv).
import { join } from "node:path";

/** The venv's Python: Scripts\python.exe on Windows, bin/python elsewhere. */
export const venvPython = (videoDir: string, platform: NodeJS.Platform = process.platform) =>
  platform === "win32" ? join(videoDir, "tts", ".venv", "Scripts", "python.exe") : join(videoDir, "tts", ".venv", "bin", "python");

export interface VoiceConfig {
  engine: "kokoro" | "google";
  voice: string;
  kokoroVoice: string;
  hinglishVoice: string;
}

/**
 * voice.py's arguments for the configured voice. Google needs GOOGLE_TTS_API_KEY; without it the
 * episode is voiced with Kokoro (`kokoroVoice`) and `note` says so.
 */
export function voiceArgs(
  episode: string,
  v: VoiceConfig,
  env: Record<string, string | undefined>,
  language: "english" | "hinglish" = "english",
): { args: string[]; note?: string } {
  const base = ["tts/voice.py", episode];
  const google = language === "hinglish" ? v.hinglishVoice : v.voice;
  if (v.engine === "google" && env.GOOGLE_TTS_API_KEY) return { args: [...base, "--engine", "google", "--voice", google] };
  if (v.engine === "google")
    return { args: [...base, "--voice", v.kokoroVoice], note: `no Google voice key (Profile → Connections), so the free Kokoro voice ${v.kokoroVoice} voiced it instead of ${google}` };
  return { args: [...base, "--voice", v.voice] };
}
