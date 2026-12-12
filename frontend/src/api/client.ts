// The only place that talks to the backend. Reads are GET; writes are POST with the dashboard header.
// Every write counts as "in flight" (the top progress bar, and state polling pauses) for at least 300 ms.
import { DASHBOARD_HEADER, type ApiError } from "@contract";

/** The backend's address: empty = same origin (the Vite proxy). Set VITE_API_URL for a frontend hosted elsewhere. */
export const API = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

/** A file the backend serves (video, cover, contact sheet, upload pack). */
export const media = (path: string) => `${API}/media?p=${encodeURIComponent(path)}`;

// ---- In-flight writes: one tiny external store ----
let inflight = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
export const writes = {
  subscribe(f: () => void) {
    listeners.add(f);
    return () => void listeners.delete(f);
  },
  count: () => inflight,
};

export class ApiFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function parse<T>(r: Response): Promise<T> {
  let body: unknown = {};
  try {
    body = await r.json();
  } catch {
    /* empty or not JSON */
  }
  if (!r.ok) throw new ApiFailure((body as Partial<ApiError>).error || `HTTP ${r.status}`, r.status);
  return body as T;
}

// ---- Login (E13): a 401 outside /api/auth means the session ended: the app shows the login page ----
let unauthorized: (() => void) | null = null;
export const onUnauthorized = (f: () => void) => void (unauthorized = f);
function checkSession(path: string, r: Response) {
  if (r.status === 401 && !path.startsWith("/api/auth/")) unauthorized?.();
}

export async function get<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(API + path, { ...init, cache: "no-store" });
  checkSession(path, r);
  return parse<T>(r);
}

const MIN_MS = 300;
let afterWrite: (() => void) | null = null;
/** Called once each write ends (the state provider refreshes then). */
export const onWriteEnd = (f: () => void) => void (afterWrite = f);

export async function post<T>(path: string, body: unknown = {}): Promise<T> {
  return send<T>(path, "application/json", JSON.stringify(body ?? {}));
}

/** E36: the LinkedIn profile PDF as the raw body, as a write like any other. */
export async function postPdf<T>(path: string, file: Blob): Promise<T> {
  return send<T>(path, "application/pdf", file);
}

/** S36.11: the user's own photo (PNG, JPEG or WebP) for a LinkedIn post, as the raw body. */
export async function postImage<T>(path: string, file: Blob): Promise<T> {
  return send<T>(path, file.type || "application/octet-stream", file);
}

/** E18: a recording (audio/wav) for voice cloning, as a write like any other. */
export async function postAudio<T>(path: string, wav: Uint8Array): Promise<T> {
  return send<T>(path, "audio/wav", new Blob([new Uint8Array(wav)], { type: "audio/wav" }));
}

/**
 * E32: a big file (a Recording Studio upload) as the raw body, with upload progress (0–1) and a way to cancel.
 * XMLHttpRequest, because fetch can't report upload progress. Counts as a write like any other.
 */
export function uploadFile<T>(path: string, file: File, onProgress: (done: number) => void, signal?: AbortSignal): Promise<T> {
  inflight++;
  emit();
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", API + path);
    xhr.setRequestHeader(DASHBOARD_HEADER, "1");
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status === 401 && !path.startsWith("/api/auth/")) unauthorized?.();
      let body: unknown = {};
      try {
        body = JSON.parse(xhr.responseText || "{}");
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else reject(new ApiFailure((body as Partial<ApiError>).error || `HTTP ${xhr.status}`, xhr.status));
    };
    xhr.onerror = () => reject(new ApiFailure("The upload stopped: check your connection and try again", 0));
    xhr.onabort = () => reject(new ApiFailure("Upload cancelled", 0));
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(file);
  }).finally(() => {
    inflight = Math.max(0, inflight - 1);
    emit();
    afterWrite?.();
  });
}

/** S18.6: a JSON write whose answer is audio (a voice sample): the audio as a Blob, or the error message thrown. */
export async function postForAudio(path: string, body: unknown): Promise<Blob> {
  return send<Blob>(path, "application/json", JSON.stringify(body ?? {}), async (r) => {
    if (r.ok && (r.headers.get("content-type") ?? "").startsWith("audio/")) return r.blob();
    return parse<never>(r.ok ? new Response("{\"error\":\"no audio came back\"}", { status: 502 }) : r);
  });
}

async function send<T>(path: string, type: string, body: BodyInit, read: (r: Response) => Promise<T> = parse<T>): Promise<T> {
  inflight++;
  emit();
  const t0 = Date.now();
  try {
    const r = await fetch(API + path, { method: "POST", headers: { [DASHBOARD_HEADER]: "1", "content-type": type }, body });
    checkSession(path, r);
    return await read(r);
  } finally {
    const wait = MIN_MS - (Date.now() - t0);
    if (wait > 0) await new Promise((res) => setTimeout(res, wait));
    inflight = Math.max(0, inflight - 1);
    emit();
    afterWrite?.();
  }
}

export const q = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  const t = s.toString();
  return t ? `?${t}` : "";
};
