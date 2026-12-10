// E32 (issue #16): the ONLY module that calls a transcription service: OpenAI's audio transcriptions endpoint with
// word timestamps (fetch + FormData, no SDK). Its model, price and key come from features.yml (audio.transcribe).
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { HeardWord, RecordingLanguage } from "./recording.ts";

export type TranscribeOptions = {
  apiKey: string;
  model: string;
  language: RecordingLanguage;
  /** Tests pass a fake. */
  fetchImpl?: typeof fetch;
  url?: string;
};

export type Transcript = { text: string; words: HeardWord[]; duration: number; language: string };

/** Sends a WAV (mono 16 kHz, under 25 MB) and returns its words with start and end times in seconds. */
export async function transcribe(wavPath: string, o: TranscribeOptions): Promise<Transcript> {
  const form = new FormData();
  form.append("file", new Blob([readFileSync(wavPath)], { type: "audio/wav" }), basename(wavPath));
  form.append("model", o.model);
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("timestamp_granularities[]", "segment");
  // Hindi comes back in Devanagari; "auto" lets mixed (Hinglish) speech be detected.
  if (o.language !== "auto") form.append("language", o.language);
  const res = await (o.fetchImpl ?? fetch)(o.url ?? "https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { authorization: `Bearer ${o.apiKey}` },
    body: form,
    signal: AbortSignal.timeout(10 * 60_000),
  });
  const body = (await res.json().catch(() => ({}))) as {
    text?: string;
    duration?: number;
    language?: string;
    words?: { word?: string; start?: number; end?: number }[];
    error?: { message?: string };
  };
  if (!res.ok) {
    const why = res.status === 401 ? "the OpenAI key was refused (check it in Profile → Connections)" : res.status === 429 ? "OpenAI is rate-limiting this key; try again in a minute" : (body.error?.message ?? `HTTP ${res.status}`).slice(0, 200);
    throw new Error(`Transcription failed: ${why}`);
  }
  const words = (body.words ?? [])
    .filter((w) => typeof w.word === "string" && typeof w.start === "number" && typeof w.end === "number")
    .map((w) => ({ word: w.word as string, start: w.start as number, end: w.end as number }));
  return { text: body.text ?? "", words: attachPunctuation(words, body.text ?? ""), duration: body.duration ?? 0, language: body.language ?? o.language };
}

/**
 * Word timestamps come without punctuation; the full text has it. Each word takes the punctuation that follows it in
 * the text (so lines can break at sentence ends and captions read naturally). Words not found keep their own form.
 */
export function attachPunctuation(words: HeardWord[], text: string): HeardWord[] {
  let at = 0;
  return words.map((w) => {
    const i = text.indexOf(w.word, at);
    if (i < 0 || i - at > 40) return w;
    let end = i + w.word.length;
    while (end < text.length && /[.,!?;:।"'')\]]/.test(text[end] as string)) end++;
    at = end;
    return { ...w, word: text.slice(i, end) };
  });
}
