// Paths and commands for the video engine in video/ (Remotion + the Kokoro venv).
import { join } from "node:path";

/** The venv's Python: Scripts\python.exe on Windows, bin/python elsewhere. */
export const venvPython = (videoDir: string, platform: NodeJS.Platform = process.platform) =>
  platform === "win32" ? join(videoDir, "tts", ".venv", "Scripts", "python.exe") : join(videoDir, "tts", ".venv", "bin", "python");
