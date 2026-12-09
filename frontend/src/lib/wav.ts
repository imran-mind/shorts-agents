// Recording the user's voice for cloning (E18): the microphone's samples → a 16-bit mono WAV at 24 kHz, the shape the
// backend accepts and Fish Audio / Sarvam take. Pure functions: the recorder component only feeds them samples.

export const WAV_RATE = 24_000;

/** Joins the captured chunks and resamples them (linear, fine for speech) to `outRate`. */
export function resample(chunks: Float32Array[], inRate: number, outRate = WAV_RATE): Float32Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const all = new Float32Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  if (inRate === outRate || total === 0) return all;
  const n = Math.floor((total * outRate) / inRate);
  const out = new Float32Array(n);
  const step = inRate / outRate;
  for (let i = 0; i < n; i++) {
    const x = i * step;
    const j = Math.floor(x);
    const f = x - j;
    out[i] = (all[j] ?? 0) * (1 - f) + (all[j + 1] ?? all[j] ?? 0) * f;
  }
  return out;
}

/** A 16-bit PCM mono WAV file of the samples (clipped to -1..1). */
export function encodeWav(samples: Float32Array, rate = WAV_RATE): Uint8Array {
  const bytes = samples.length * 2;
  const out = new Uint8Array(44 + bytes);
  const v = new DataView(out.buffer);
  const put = (at: number, s: string) => [...s].forEach((ch, i) => (out[at + i] = ch.charCodeAt(0)));
  put(0, "RIFF");
  v.setUint32(4, 36 + bytes, true);
  put(8, "WAVE");
  put(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  put(36, "data");
  v.setUint32(40, bytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return out;
}

/** How loud a chunk is, 0–1 (root mean square, scaled so normal speech fills most of the meter). */
export function level(chunk: Float32Array): number {
  if (!chunk.length) return 0;
  let sum = 0;
  for (const s of chunk) sum += s * s;
  return Math.min(1, Math.sqrt(sum / chunk.length) * 4);
}

/** 83.4 → "1:23". */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
