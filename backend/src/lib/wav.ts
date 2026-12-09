// WAV files for voice cloning (E18): check what the browser uploaded, and cut a shorter reference for Sarvam.
// Only one shape is accepted: PCM, 16-bit, mono, 16–48 kHz (what the dashboard's recorder makes).

export interface WavInfo {
  sampleRate: number;
  seconds: number;
  /** Where the samples start, and how many bytes they take. */
  dataOffset: number;
  dataBytes: number;
}

/** The WAV's facts, or an error a person can act on. */
export function readWav(buf: Uint8Array): WavInfo {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (at: number) => String.fromCharCode(...buf.subarray(at, at + 4));
  if (buf.byteLength < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("The recording isn't a WAV file");
  let fmt: { format: number; channels: number; sampleRate: number; bits: number } | null = null;
  let at = 12;
  while (at + 8 <= buf.byteLength) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === "fmt " && size >= 16 && body + 16 <= buf.byteLength) {
      fmt = { format: view.getUint16(body, true), channels: view.getUint16(body + 2, true), sampleRate: view.getUint32(body + 4, true), bits: view.getUint16(body + 14, true) };
    } else if (id === "data") {
      if (!fmt) throw new Error("The WAV file has no format block before its samples");
      if (fmt.format !== 1 || fmt.bits !== 16) throw new Error("The recording must be 16-bit PCM");
      if (fmt.channels !== 1) throw new Error("The recording must be mono");
      if (fmt.sampleRate < 16_000 || fmt.sampleRate > 48_000) throw new Error("The recording must be 16–48 kHz");
      const dataBytes = Math.min(size, buf.byteLength - body) & ~1;
      return { sampleRate: fmt.sampleRate, seconds: dataBytes / 2 / fmt.sampleRate, dataOffset: body, dataBytes };
    }
    at = body + size + (size & 1); // chunks are padded to an even length
  }
  throw new Error("The WAV file has no samples");
}

/** A WAV header for 16-bit mono PCM samples. */
export function wavHeader(sampleRate: number, dataBytes: number): Uint8Array {
  const h = new Uint8Array(44);
  const v = new DataView(h.buffer);
  const put = (at: number, s: string) => [...s].forEach((ch, i) => (h[at + i] = ch.charCodeAt(0)));
  put(0, "RIFF");
  v.setUint32(4, 36 + dataBytes, true);
  put(8, "WAVE");
  put(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); // bytes a second
  v.setUint16(32, 2, true); // bytes a frame
  v.setUint16(34, 16, true);
  put(36, "data");
  v.setUint32(40, dataBytes, true);
  return h;
}

/** The first `seconds` of a WAV (the whole file when it is shorter), as a new plain WAV. */
export function sliceWav(buf: Uint8Array, seconds: number): Uint8Array {
  const w = readWav(buf);
  const bytes = Math.min(w.dataBytes, Math.floor(seconds * w.sampleRate) * 2);
  const out = new Uint8Array(44 + bytes);
  out.set(wavHeader(w.sampleRate, bytes), 0);
  out.set(buf.subarray(w.dataOffset, w.dataOffset + bytes), 44);
  return out;
}
