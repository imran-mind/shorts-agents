// A run → its document in the `videos` collection: what the video is, where it is now, and where its files are.
// Pure. Reuses the Video drafts rules (title, status, cost, time to make) so the dashboard and the database agree.
import { draftsOf } from "../api/drafts.ts";
import type { VideoDoc } from "./db.ts";
import type { RunData } from "./schemas.ts";

/** Null until the run has an episode and a rendered MP4. */
export function videoDocOf(userId: string, run: RunData): VideoDoc | null {
  const d = draftsOf([run])[0];
  if (!d) return null;
  const video = run.video as { sheet?: string } | undefined;
  const render = run.render as { sheet?: string } | undefined;
  const publish = run.publish as { archive?: string; pack?: string } | undefined;
  // E15: with Cloud Storage, the entry keeps only the bucket URLs (gs://…), never a file on the server.
  const blob = run.blob as { mp4?: string; cover?: string; sheet?: string } | undefined;
  return {
    userId,
    episode: d.episode,
    runId: d.runId,
    date: d.date,
    title: d.title,
    version: d.version,
    status: d.status,
    seconds: d.seconds,
    costUsd: d.costUsd,
    makeMs: d.makeMs,
    youtubeId: d.youtubeId,
    postAt: d.postAt,
    paths: {
      mp4: blob?.mp4 ?? d.mp4,
      cover: blob ? (blob.cover ?? null) : d.cover,
      sheet: blob ? (blob.sheet ?? null) : (video?.sheet ?? render?.sheet ?? null),
      archive: publish?.archive ?? null,
      uploadPack: publish?.pack ?? null,
    },
  };
}
