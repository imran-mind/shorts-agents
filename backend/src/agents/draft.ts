// `draft <eNN>`: upload an approved episode as a private YouTube video with no publish time (a draft only I can see).
// It doesn't schedule anything or touch posted.json; the run's publish step is separate. Safe to repeat.
import { disclosureOfRun } from "../lib/safety.ts";
import type { Run, Store } from "../lib/store.ts";
import type { Uploader } from "../lib/youtube.ts";
import { fullDescription, type Meta } from "./publish.ts";
import { runForEpisode } from "../tick.ts";
import { approvalOf } from "./approval.ts";
import { blobFromEnv } from "../lib/blob.ts";
import { BLOB_TMP, coverOf, mp4Of } from "../lib/videofiles.ts";

export interface DraftState {
  youtubeId: string;
  at: string;
  thumbnail: boolean;
}

export async function uploadDraft(store: Pick<Store, "allRuns" | "runState" | "cfg">, episode: string, uploader: Uploader, now: Date): Promise<string[]> {
  const run = runForEpisode(store, episode);
  if (!run) throw new Error(`No run made ${episode}`);
  if (approvalOf(run)?.status !== "approved") throw new Error(`${episode} isn't approved: approve it first (\`npx tsx src/cli.ts approve ${episode}\`)`);
  return uploadPrivate(run, uploader, store.cfg().publish.madeForKids, now);
}

/** Uploads the run's video as a private YouTube video with no publish time, with the cover as thumbnail. Once per run (`run.draft`). */
export async function uploadPrivate(run: Run, uploader: Uploader, madeForKids: boolean, now: Date): Promise<string[]> {
  const episode = String(run.episode);
  const meta = run.meta as Meta | undefined;
  if (!meta || !(run.render as { mp4?: string } | undefined)?.mp4) throw new Error(`${episode} has no metadata or MP4 yet: finish the run first`);
  // E15: the working copy, or the file back from Cloud Storage (BLOB_BUCKET).
  const blob = blobFromEnv(process.env);
  const mp4 = await mp4Of(run, blob, BLOB_TMP);
  const cover = await coverOf(run, blob, BLOB_TMP);

  const lines: string[] = [];
  let d = run.draft as DraftState | undefined;
  if (!d) {
    const youtubeId = await uploader.upload({
      file: mp4,
      title: meta.title,
      description: fullDescription(meta),
      tags: meta.tags,
      publishAt: null,
      madeForKids,
      syntheticMedia: disclosureOfRun(run).required, // E28
    });
    d = { youtubeId, at: now.toISOString(), thumbnail: false };
    run.draft = d; // saved at once: a re-run never uploads twice
    run.note(`draft: uploaded ${episode} as a private draft ${youtubeId}`);
    run.save();
    lines.push(`Uploaded ${episode} as a private draft: https://studio.youtube.com/video/${youtubeId}/edit`);
  } else lines.push(`${episode} is already a draft: https://studio.youtube.com/video/${d.youtubeId}/edit`);

  if (cover && !d.thumbnail) {
    try {
      await uploader.setThumbnail(d.youtubeId, cover);
      d.thumbnail = true;
      lines.push("Thumbnail set from the cover");
    } catch (e) {
      lines.push(`Thumbnail not set: ${e instanceof Error ? e.message : String(e)}`);
    }
    run.draft = d;
    run.save();
  }
  return lines;
}
