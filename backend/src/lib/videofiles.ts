// A run's video files and Cloud Storage (E15): upload when the video is ready, get the file back when a step needs
// it, and delete everything one day after the video is done. Without a bucket (BLOB_BUCKET unset) files stay local.
import { existsSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { blobKey, isGs, type BlobStore } from "./blob.ts";
import { earlyKey, startEarly } from "./early.ts";
import type { RunData } from "./schemas.ts";

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Where a step downloads a file it needs back from the bucket (temporary; the cleanup empties the system temp). */
export const BLOB_TMP = join(tmpdir(), "shorts-blob");

/** Where a run's files went in the bucket (run.blob). */
export interface RunBlob {
  version: number;
  mp4: string;
  cover?: string;
  sheet?: string;
  at: string;
}

/** Set once the video was deleted, one day after it was done (run.expired). */
export interface Expired {
  at: string;
  reason: "rejected" | "on-youtube";
}

const render = (run: RunData) => run.render as { mp4?: string; sheet?: string } | undefined;
const meta = (run: RunData) => run.meta as { cover?: string } | undefined;
const sheetOf = (run: RunData) => (run.video as { sheet?: string } | undefined)?.sheet ?? render(run)?.sheet;

/**
 * Uploads the run's MP4, cover and contact sheet for this version (once; a new version replaces the old objects).
 * Returns the bucket URLs, or null when there is no bucket.
 */
export async function saveToBlob(run: RunData & { save(): void }, blob: BlobStore | null, userId: string, version: number, now: Date, preMp4?: string): Promise<RunBlob | null> {
  if (!blob) return null;
  const episode = String(run.episode ?? "");
  const mp4 = render(run)?.mp4;
  if (!mp4 || !existsSync(mp4)) throw new Error(`No rendered video for ${episode} to store`);
  const old = run.blob as RunBlob | undefined;
  if (old?.version === version) return old;
  const put = (file: string | undefined) => (file && existsSync(file) ? blob.put(file, blobKey(userId, episode, version, basename(file))) : Promise.resolve(undefined));
  // S41.6: the MP4 may already be in the bucket (uploaded while the cover was made); the same key, so nothing to redo.
  const [m, cover, sheet] = await Promise.all([preMp4 ?? put(mp4), put(meta(run)?.cover), put(sheetOf(run))]);
  const saved: RunBlob = { version, mp4: m!, ...(cover ? { cover } : {}), ...(sheet ? { sheet } : {}), at: now.toISOString() };
  run.blob = saved;
  run.save();
  if (old) await removeBlobs(old, blob); // the previous version
  return saved;
}

async function removeBlobs(b: RunBlob, blob: BlobStore): Promise<void> {
  for (const u of [b.mp4, b.cover, b.sheet]) if (isGs(u)) await blob.remove(u);
}

/**
 * S41.6 (E41, issue #94): the key an early upload of this MP4 is made under: the file (path, size, time), its version
 * and owner. approval takes the early upload only when it matches; any other file or version uploads again.
 */
export function uploadKey(mp4: string, version: number, userId: string, episode: string): string {
  const st = existsSync(mp4) ? statSync(mp4) : null;
  return earlyKey({ mp4, size: st?.size ?? null, mtime: st?.mtimeMs ?? null, version, userId, episode });
}

/**
 * S41.6: starts the MP4's upload as soon as the final render is done, so it runs while the cover is made. No bucket
 * (or no episode) → nothing. Never throws: a failed upload is kept and approval uploads it again.
 */
export function startEarlyUpload(run: { date: string; episode?: unknown }, mp4: string, opts: { blob: BlobStore | null; userId: string; version: number }): void {
  const episode = String(run.episode ?? "");
  const blob = opts.blob;
  if (!blob || !episode || !existsSync(mp4)) return;
  startEarly(run.date, "upload", "approval", uploadKey(mp4, opts.version, opts.userId, episode), async () =>
    blob.put(mp4, blobKey(opts.userId, episode, opts.version, basename(mp4))),
  );
}

/** The local MP4 the step can read: the working copy if it's still here, else downloaded from the bucket into `tmpDir`. */
export async function mp4Of(run: RunData, blob: BlobStore | null, tmpDir: string): Promise<string> {
  return fileOf(render(run)?.mp4, (run.blob as RunBlob | undefined)?.mp4, blob, tmpDir, `${String(run.episode)} has no rendered video`);
}

/** The local cover, the same way (for the YouTube thumbnail and Telegram). Null when there is none. */
export async function coverOf(run: RunData, blob: BlobStore | null, tmpDir: string): Promise<string | null> {
  const local = meta(run)?.cover;
  const remote = (run.blob as RunBlob | undefined)?.cover;
  if (!local && !remote) return null;
  return fileOf(local, remote, blob, tmpDir, "no cover").catch(() => null);
}

async function fileOf(local: string | undefined, remote: string | undefined, blob: BlobStore | null, tmpDir: string, missing: string): Promise<string> {
  if (local && existsSync(local)) return local;
  if (blob && isGs(remote)) {
    const to = join(tmpDir, remote.split("/").slice(-2).join("-"));
    return existsSync(to) ? to : blob.download(remote, to);
  }
  if (local && !blob) return local; // no bucket: as before (the step that reads it says if it's missing)
  throw new Error(`${missing}: the file isn't here${remote && !blob ? " and Cloud Storage isn't set up (BLOB_BUCKET)" : ""}`);
}

/** When the video was done: rejected (the decision), or approved and on YouTube (the upload). Null while it isn't. */
export function doneAt(run: RunData): { at: string; reason: Expired["reason"] } | null {
  const a = run.approval as { status?: string; decidedAt?: string } | undefined;
  if (a?.status === "rejected" && a.decidedAt) return { at: a.decidedAt, reason: "rejected" };
  if (a?.status !== "approved") return null;
  const draftAt = (run.draft as { at?: string } | undefined)?.at;
  const uploadedAt = (run.publish as { uploadedAt?: string } | undefined)?.uploadedAt;
  const at = [draftAt, uploadedAt].filter((t): t is string => !!t).sort()[0];
  return at ? { at, reason: "on-youtube" } : null;
}

/** True when the run's video should be deleted now: done one day ago or more, and not deleted yet. */
export function expiryDue(run: RunData, now: Date): boolean {
  if (run.expired) return false;
  const d = doneAt(run);
  return !!d && now.getTime() - Date.parse(d.at) >= DAY_MS;
}

/**
 * Deletes a done video one day later: the bucket objects, the local files, then marks the run expired and saves it
 * (the save deletes its MongoDB entry: see syncVideo). Safe to run twice.
 */
/** S19.11 Delete Profile: a run's video, cover and contact sheet, in Cloud Storage and on disk, now. Never throws. */
export async function removeRunFiles(run: RunData, blob: BlobStore | null): Promise<void> {
  const b = run.blob as RunBlob | undefined;
  if (b && blob) await removeBlobs(b, blob).catch(() => {});
  for (const f of [render(run)?.mp4, meta(run)?.cover, sheetOf(run)]) if (f && !isGs(f)) rmSync(f, { force: true });
}

export async function expireRun(run: RunData & { save(): void; note(msg: string): void }, blob: BlobStore | null, tmpDir: string, now: Date): Promise<boolean> {
  if (!expiryDue(run, now)) return false;
  const reason = doneAt(run)!.reason;
  const b = run.blob as RunBlob | undefined;
  if (b && blob) await removeBlobs(b, blob);
  for (const f of [render(run)?.mp4, meta(run)?.cover, sheetOf(run), ...(b ? [b.mp4, b.cover, b.sheet].filter(isGs).map((u) => join(tmpDir, u.split("/").slice(-2).join("-"))) : [])])
    if (f && !isGs(f)) rmSync(f, { force: true });
  run.expired = { at: now.toISOString(), reason } satisfies Expired;
  run.note(`expired: the video was deleted, 1 day after it was ${reason === "rejected" ? "rejected" : "on YouTube"}`);
  return true;
}

/** The MongoDB side of a run save: an expired run's video entry is deleted; any other run's is kept up to date. */
export async function syncVideo<D>(run: RunData, doc: D | null, sink: { upsert(doc: D): Promise<void>; remove(episode: string): Promise<void> }): Promise<void> {
  if (run.expired && typeof run.episode === "string") return sink.remove(run.episode);
  if (doc) await sink.upsert(doc);
}
