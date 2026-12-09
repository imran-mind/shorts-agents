// A test WAV (E18): 16-bit mono PCM of quiet noise, like the dashboard's recorder makes.
import { wavHeader } from "../src/lib/wav.ts";

export function wav(seconds: number, rate = 24_000): Uint8Array {
  const bytes = Math.round(seconds * rate) * 2;
  const out = new Uint8Array(44 + bytes);
  out.set(wavHeader(rate, bytes));
  for (let i = 44; i < out.length; i += 2) out[i] = i % 7;
  return out;
}
