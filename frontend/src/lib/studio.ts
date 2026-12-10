// E32 (issue #16): Recording Studio's pure helpers: the file check before an upload, the size text, the project rows.
import type { RecordingLanguage, RecordingLimits, VideoRow } from "@contract";

export const LANGUAGES: { id: RecordingLanguage; label: string }[] = [
  { id: "auto", label: "Detect it (English, Hindi or both)" },
  { id: "en", label: "English" },
  { id: "hi", label: "Hindi (captions in Devanagari)" },
];

/** What the steps are, for "How it works". */
export const HOW = [
  { id: "upload", title: "Upload", text: "Your recording (talking to camera, a podcast clip, a voice-over). Your real voice stays." },
  { id: "animate", title: "We animate it", text: "Every word is transcribed with its timing, then scenes, captions and music are made to match what you say." },
  { id: "review", title: "Review & publish", text: "It lands in Video drafts like any video: approve, switch layout or post it." },
] as const;

/** Some browsers leave the type empty (or say "video/x-m4a"); the extension decides then. */
const BY_EXT: Record<string, string> = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", m4a: "audio/mp4", mp3: "audio/mpeg", wav: "audio/wav" };

/** The Content-Type to send for a file, or null when Recording Studio doesn't take it. */
export function typeOf(name: string, type: string, accepted: readonly string[]): string | null {
  if (type && accepted.includes(type)) return type;
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const t = BY_EXT[ext];
  return t && accepted.includes(t) ? t : null;
}

/** The check before an upload starts: the type and the size. Null = fine; else what to do. */
export function fileProblem(f: { name: string; type: string; size: number }, limits: Pick<RecordingLimits, "maxMb" | "types">): string | null {
  if (!typeOf(f.name, f.type, limits.types)) return "Pick an MP4, MOV or WebM video, or an M4A, MP3 or WAV recording";
  if (f.size === 0) return "This file is empty";
  if (f.size > limits.maxMb * 1e6) return `This file is ${sizeText(f.size)}; the limit is ${limits.maxMb} MB. Trim or compress it first`;
  return null;
}

export const sizeText = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

/** The name to send: the file's name without its extension. */
export const nameOf = (file: string) => file.replace(/\.[a-z0-9]{2,4}$/i, "").trim().slice(0, 60) || "My recording";

/** The user's Recording Studio projects, newest first (the server sorts). */
export const recordings = (rows: readonly VideoRow[]) => rows.filter((r) => r.source === "recording");
