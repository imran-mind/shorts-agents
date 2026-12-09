// Voice cloning (E18): the only module that calls Fish Audio's and Sarvam's cloning endpoints.
// The recording is sent once, from memory, to make a private voice at the provider; only the provider's id comes back.
// Errors are plain advice and never contain the key.
import type { CloneLanguageCode } from "./clonescripts.ts";
import { SARVAM_CLONE_SECONDS, type CloneProvider } from "./voices.ts";
import { sliceWav } from "./wav.ts";

export interface CloneOptions {
  key: string;
  /** Shown in the provider's dashboard, e.g. "Shorts Agent · u-abc". */
  title: string;
  /** What the user read aloud (Fish uses it instead of guessing the words). */
  transcript?: string;
  /** The language the user read in (S18.7): Sarvam's `language`. */
  language: CloneLanguageCode;
  fetch?: typeof fetch;
}

const TIMEOUT_MS = 120_000;
const LABEL: Record<CloneProvider, string> = { fish: "Fish Audio", sarvam: "Sarvam" };

/** The provider's own words from an error body, trimmed (never the request, so never the key). */
export async function reason(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const j = JSON.parse(text) as { message?: unknown; detail?: unknown; error?: { message?: unknown } | string };
    const m = j.message ?? j.detail ?? (typeof j.error === "string" ? j.error : j.error?.message);
    return typeof m === "string" ? m.slice(0, 200) : JSON.stringify(m ?? j).slice(0, 200);
  } catch {
    return text.slice(0, 200);
  }
}

async function failure(p: CloneProvider, res: Response): Promise<Error> {
  const name = LABEL[p];
  const why = await reason(res);
  if (res.status === 401 || res.status === 403) return new Error(`${name} refused the key: check it in Profile → Audio settings`);
  if (res.status === 402) return new Error(`${name} says the account has no credit left`);
  if (res.status === 429) return new Error(`${name} is busy (too many requests): try again in a minute`);
  return new Error(`${name} couldn't clone the voice (HTTP ${res.status})${why ? `: ${why}` : ""}`);
}

const wavBlob = (wav: Uint8Array) => new Blob([new Uint8Array(wav)], { type: "audio/wav" });

/** Makes a private cloned voice from a WAV recording; returns the provider's id for it. */
export async function cloneVoice(p: CloneProvider, wav: Uint8Array, o: CloneOptions): Promise<{ id: string }> {
  const f = o.fetch ?? fetch;
  const form = new FormData();
  let url: string;
  let headers: Record<string, string>;
  if (p === "fish") {
    url = "https://api.fish.audio/model";
    headers = { authorization: `Bearer ${o.key}` };
    form.set("type", "tts");
    form.set("title", o.title);
    form.set("train_mode", "fast");
    form.set("visibility", "private");
    form.set("enhance_audio_quality", "true");
    form.set("voices", wavBlob(wav), "voice.wav");
    if (o.transcript) form.set("texts", o.transcript);
  } else {
    url = "https://api.sarvam.ai/voices/create";
    headers = { "api-subscription-key": o.key };
    form.set("name", o.title);
    form.set("language", o.language);
    form.set("file", wavBlob(sliceWav(wav, SARVAM_CLONE_SECONDS)), "voice.wav"); // Sarvam wants a 10–15 s reference
  }
  let res: Response;
  try {
    res = await f(url, { method: "POST", headers, body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Error(`Couldn't reach ${LABEL[p]}: try again in a minute`);
  }
  if (!res.ok) throw await failure(p, res);
  const body = (await res.json().catch(() => null)) as { _id?: unknown; id?: unknown; data?: { voice_id?: unknown }; voice_id?: unknown } | null;
  const id = p === "fish" ? (body?._id ?? body?.id) : (body?.data?.voice_id ?? body?.voice_id);
  if (typeof id !== "string" || !id) throw new Error(`${LABEL[p]} made the voice but sent no id back: try again`);
  return { id };
}

/** Deletes a cloned voice at the provider. A voice that's already gone counts as deleted. */
export async function deleteVoice(p: CloneProvider, id: string, o: { key: string; fetch?: typeof fetch }): Promise<void> {
  const f = o.fetch ?? fetch;
  const url = p === "fish" ? `https://api.fish.audio/model/${encodeURIComponent(id)}` : `https://api.sarvam.ai/voices/delete/${encodeURIComponent(id)}`;
  const headers: Record<string, string> = p === "fish" ? { authorization: `Bearer ${o.key}` } : { "api-subscription-key": o.key };
  let res: Response;
  try {
    res = await f(url, { method: "DELETE", headers, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Error(`Couldn't reach ${LABEL[p]} to delete the voice: try again in a minute`);
  }
  if (res.ok || res.status === 404) return;
  throw await failure(p, res);
}
