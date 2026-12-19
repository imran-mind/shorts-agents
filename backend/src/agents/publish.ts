// Publish: archive the approved episode, then schedule it on YouTube (after the API audit) or
// write an upload pack and tell me how to upload it by hand.
import { trackEvent } from "../lib/events.ts";
import { disclosureLine, disclosureOfRun, type Disclosure } from "../lib/safety.ts";
import { statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { archiveEpisode } from "../lib/archive.ts";
import { createAuth } from "../lib/oauth.ts";
import { publishSlot, slotLabel } from "../lib/schedule.ts";
import { scriptSchema, type Posted } from "../lib/schemas.ts";
import { shown } from "../lib/scriptCheck.ts";
import { localDate, ROOT, store as defaultStore, type Run, type Store } from "../lib/store.ts";
import { telegramFromEnv, type Telegram } from "../lib/telegram.ts";
import { createUploader, quotaLimit, type Uploader } from "../lib/youtube.ts";
import { approvalOf } from "./approval.ts";
import { uploadPrivate } from "./draft.ts";
import { markMade } from "./strategy.ts";
import { blobFromEnv, type BlobStore } from "../lib/blob.ts";
import { BLOB_TMP, coverOf, mp4Of } from "../lib/videofiles.ts";
import { LAYOUTS } from "../lib/layouts.ts";
import { runLayout } from "../lib/settings.ts";

export interface Meta {
  title: string;
  description: string;
  hashtags: string[];
  tags: string[];
  pinnedComment: string;
  cover?: string;
}

export interface PublishState {
  mode: "upload" | "pack";
  postAt: string;
  archive: string;
  pack?: string;
  youtubeId?: string;
  thumbnail?: boolean;
  notified?: boolean;
  /** E15: when the video reached YouTube (the scheduled upload); one day later its files are deleted. */
  uploadedAt?: string;
}

/** The description as posted: the text, then the hashtags. */
export const fullDescription = (meta: Meta) => [meta.description.trim(), meta.hashtags.join(" ")].filter(Boolean).join("\n\n");

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** upload-pack.txt: everything to paste into YouTube Studio, in upload order. */
export function packText(o: { episode: string; meta: Meta; mp4: string; postAt: Date; timezone: string; madeForKids: boolean; short?: boolean; disclosure?: Disclosure }): string {
  return [
    `UPLOAD PACK · ${o.episode}`,
    `Video: ${basename(o.mp4)}`,
    "",
    "1. YouTube Studio → Create → Upload video, pick the file above.",
    "",
    "2. TITLE",
    o.meta.title,
    "",
    "3. DESCRIPTION",
    fullDescription(o.meta),
    "",
    "TAGS (Show more → Tags)",
    o.meta.tags.join(", "),
    "",
    `THUMBNAIL: ${o.meta.cover ? basename(o.meta.cover) : "(none)"}${o.short === false ? "" : " (only if Studio offers it for Shorts)"}`,
    `AUDIENCE: ${o.madeForKids ? "Yes, it's made for kids" : "No, it's not made for kids"}`,
    disclosureLine(o.disclosure ?? { required: true, reasons: ["the voice is AI-generated"] }), // E28: this video's own decision
    "",
    "4. SCHEDULE",
    `${slotLabel(o.postAt, o.timezone)} (${o.timezone}) = ${o.postAt.toISOString()}`,
    "",
    "5. PINNED COMMENT (post it after the video is live, then pin it)",
    o.meta.pinnedComment,
    "",
    `When it's uploaded: npx tsx src/cli.ts posted ${o.episode} <youtube link or id>`,
    "",
  ].join("\n");
}

/** The phone message for a pack (mockup screen 6). Title, description and comment follow as separate messages to copy. */
export function packMessage(o: { episode: string; mp4: string; mb: number; seconds: number; postAt: string; dir: string }): string {
  return [
    "Upload pack ready",
    "Your YouTube API audit is still pending, so upload this one by hand. It takes about 2 minutes.",
    "",
    `🎬 ${basename(o.mp4)} · ${o.mb.toFixed(1)} MB · ${mmss(o.seconds)}`,
    `Folder: ${o.dir}`,
    "",
    "1. Open YouTube Studio → Upload",
    "2. Title (next message)",
    "3. Description + tags (next message)",
    `4. Schedule: ${o.postAt}`,
    "5. Pinned comment (last message)",
    "",
    `When it's up, run: npx tsx src/cli.ts posted ${o.episode} <link>`,
  ].join("\n");
}

/** Adds or replaces this episode's posted.json entry. */
export const upsertPosted = (posted: Posted, entry: Posted[number]): Posted => [...posted.filter((p) => p.episode !== entry.episode), entry];

export interface PublishDeps {
  store: Pick<Store, "cfg" | "posted" | "contentMap">;
  tg: () => Telegram;
  now: () => Date;
  /** The project root that relative archive paths start from. */
  root: string;
  /** YouTube uploads, or null when there's no login. */
  uploader: () => Uploader | null;
  /** E15: Cloud Storage, when the video's files live there (BLOB_BUCKET). */
  blob?: () => BlobStore | null;
}

/** An uploader when there's a YouTube app (the user's own or the site's, E19) and YouTube is connected. */
export function uploaderFromEnv(dataDir: string): Uploader | null {
  const auth = createAuth({ clientId: process.env.YT_CLIENT_ID, clientSecret: process.env.YT_CLIENT_SECRET, dataDir });
  if (!process.env.YT_CLIENT_ID || !process.env.YT_CLIENT_SECRET || !auth.loggedIn()) return null;
  return createUploader({ accessToken: () => auth.accessToken(), units: { dataDir, today: defaultStore.today, limit: () => quotaLimit(process.env, "write") } });
}

const defaultDeps = (): PublishDeps => ({
  store: defaultStore,
  tg: () => telegramFromEnv(),
  now: () => new Date(),
  root: ROOT,
  uploader: () => uploaderFromEnv(defaultStore.dataDir),
});

const yearIn = (at: Date, timeZone: string) => Number(new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric" }).format(at));

export async function run(state: Run, deps: PublishDeps = defaultDeps()): Promise<void> {
  const cfg = deps.store.cfg();
  const id = state.episode;
  if (typeof id !== "string") throw new Error("No episode in this run yet: run `step video` first");
  // Safety: never publish anything I haven't approved (approval sets this, also when approval is off in config).
  const approval = approvalOf(state);
  if (approval?.status !== "approved") throw new Error(`${id} isn't approved: approve it on Telegram or run \`approve ${id}\``);
  const meta = state.meta as Meta | undefined;
  const render = state.render as { mp4?: string; mb?: number } | undefined;
  if (!meta?.title || !render?.mp4) throw new Error("No rendered video or metadata yet: run `step cover` first");
  // E15: the working copy, or the file back from Cloud Storage.
  const blob = (deps.blob ?? (() => blobFromEnv(process.env)))();
  const mp4 = await mp4Of(state, blob, BLOB_TMP);
  const cover = (await coverOf(state, blob, BLOB_TMP)) ?? undefined;
  const script = scriptSchema.parse(state.script);
  const previous = state.publish as PublishState | undefined;

  const posted = deps.store.posted.get();
  const mine = posted.find((p) => p.episode === id);
  const postAt = mine?.postAt ? new Date(mine.postAt) : publishSlot(cfg.publish, posted, deps.now());
  const label = slotLabel(postAt, cfg.publish.timezone);

  const dir = archiveEpisode(
    { root: cfg.archive.root, episode: id, slug: script.slug, year: yearIn(postAt, cfg.publish.timezone), mp4, cover, script: state.script, meta, factcheck: state.factcheck, copyMedia: !blob },
    deps.root,
  );

  // Record the slot before anything is sent, so a re-run never takes a second one.
  const topic = (state.topic as { topic?: string } | undefined)?.topic;
  const s = state.script as { hook?: string; hookType?: string };
  deps.store.posted.set(
    upsertPosted(posted, { ...mine, episode: id, title: meta.title, topic, hook: shown(script.lines[0] ?? ""), hookTemplate: s.hook, hookType: s.hookType, style: typeof state.style === "string" ? state.style : undefined, postAt: postAt.toISOString(), archive: dir }),
  );

  deps.store.contentMap.set(markMade(deps.store.contentMap.get(), state.date, topic, id, localDate(deps.now())));
  await otherPlatforms(state, deps, id, mp4);

  const uploader = cfg.publish.auditPassed ? deps.uploader() : null;
  if (uploader) return upload(state, deps, uploader, { id, meta: { ...meta, ...(cover ? { cover } : {}) }, mp4, postAt, label, dir, previous });
  if (cfg.publish.auditPassed) state.note("publish: publish.auditPassed is true but there's no YouTube login (run `login`); making an upload pack instead");

  const pack = join(dir, "upload-pack.txt");
  writeFileSync(pack, packText({ episode: id, meta, mp4, postAt, timezone: cfg.publish.timezone, madeForKids: cfg.publish.madeForKids, short: LAYOUTS[runLayout(state, cfg)].short, disclosure: disclosureOfRun(state) }));
  const result: PublishState = { mode: "pack", postAt: postAt.toISOString(), archive: dir, pack, youtubeId: mine?.youtubeId, notified: previous?.notified };
  if (!result.notified) {
    const tg = deps.tg();
    if (tg.configured()) {
      const seconds = (state.video as { duration?: number } | undefined)?.duration ?? 0;
      const mb = render.mb ?? statSync(mp4).size / 1e6;
      try {
        await tg.notify(packMessage({ episode: id, mp4, mb, seconds, postAt: label, dir }));
        await tg.notify(meta.title);
        await tg.notify(`${fullDescription(meta)}\n\nTags: ${meta.tags.join(", ")}`);
        await tg.notify(meta.pinnedComment);
        result.notified = true;
      } catch (e) {
        state.note(`publish: Telegram send failed (${e instanceof Error ? e.message : e}); the pack is in ${pack}`);
      }
    }
  }
  state.publish = result;
  trackEvent("VideoPublished", { episode: id, mode: "pack", layout: typeof state.layout === "string" ? state.layout : "reel" });
  state.note(`publish: upload pack for ${id} (${label}) in ${dir}`);
  await privateCopy(state, deps, id, uploader ?? deps.uploader());
}

/** Before the audit: the approved video also goes to YouTube as a private video (no publish time), so it's there to check and to publish by hand. */
async function privateCopy(state: Run, deps: PublishDeps, id: string, uploader: Uploader | null): Promise<void> {
  if (!uploader) {
    state.note("publish: no YouTube login, so no private copy on YouTube yet: press Connect YouTube (Profile) and the next tick uploads it");
    return;
  }
  const had = (state.draft as { youtubeId?: string } | undefined)?.youtubeId;
  try {
    await uploadPrivate(state, uploader, deps.store.cfg().publish.madeForKids, deps.now());
  } catch (e) {
    state.note(`publish: private upload failed (${e instanceof Error ? e.message : e}); retry with \`draft ${id}\``);
    return;
  }
  const yt = (state.draft as { youtubeId?: string } | undefined)?.youtubeId;
  if (!yt || had) return;
  state.note(`publish: uploaded ${id} as a private video ${yt}`);
  const tg = deps.tg();
  if (tg.configured()) await tg.notify(`${id} is on YouTube as a private video: https://studio.youtube.com/video/${yt}/edit`).catch(() => {});
}

/** S19.8: how often the tick tries a missing private upload again, and the wait between tries (no two at once). */
export const PRIVATE_TRIES = 3;
const PRIVATE_WAIT_MS = 10 * 60_000;

/** Whether an approved, published-as-a-pack run still lacks its private copy on YouTube and may be tried again. */
export function privateDue(run: Run, posted: Posted, now: Date): boolean {
  if (approvalOf(run)?.status !== "approved" || !run.done.includes("publish") || run.expired) return false;
  if ((run.publish as PublishState | undefined)?.mode !== "pack" || (run.draft as { youtubeId?: string } | undefined)?.youtubeId) return false;
  if (posted.find((p) => p.episode === run.episode)?.youtubeId) return false; // uploaded by hand
  const t = run.privateTry as { n: number; at: string } | undefined;
  return !t || (t.n < PRIVATE_TRIES && now.getTime() - Date.parse(t.at) >= PRIVATE_WAIT_MS);
}

/** S19.8: the tick uploads an approved video whose private copy was skipped (YouTube not connected then) or failed. */
export async function retryPrivate(runs: Run[], deps: PublishDeps = defaultDeps()): Promise<void> {
  for (const run of runs) {
    if (!privateDue(run, deps.store.posted.get(), deps.now())) continue;
    const uploader = deps.uploader();
    if (!uploader) return; // still not connected: not a try
    run.privateTry = { n: ((run.privateTry as { n: number } | undefined)?.n ?? 0) + 1, at: deps.now().toISOString() };
    run.save(); // before the upload, so another tick doesn't upload it too
    await privateCopy(run, deps, String(run.episode), uploader);
    run.save();
  }
}

/** A YouTube video ID from an ID or any youtube.com / youtu.be link (Shorts links too). */
export function youtubeIdFrom(input: string): string | null {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/live\/|\/embed\/|\/video\/)([\w-]{11})(?![\w-])/.exec(s);
  return m?.[1] ?? null;
}

/** A video's link: a /shorts/ link for a Short, a watch link for a 16:9 video (S22.8). */
export const videoLink = (youtubeId: string, short: boolean): string => (short ? `https://youtube.com/shorts/${youtubeId}` : `https://youtube.com/watch?v=${youtubeId}`);

/** The `posted` command: records the YouTube ID of an episode I uploaded by hand. */
export function recordPosted(store: Pick<Store, "posted">, episode: string, link: string): string {
  const youtubeId = youtubeIdFrom(link);
  if (!youtubeId) throw new Error(`"${link}" isn't a YouTube link or video ID`);
  const posted = store.posted.get();
  const entry = posted.find((p) => p.episode === episode);
  if (!entry) throw new Error(`${episode} has no upload pack yet (not in posted.json): run the publish step first`);
  const other = posted.find((p) => p.youtubeId === youtubeId && p.episode !== episode);
  if (other) throw new Error(`${youtubeId} is already recorded for ${other.episode}`);
  store.posted.set(upsertPosted(posted, { ...entry, youtubeId }));
  return `Recorded ${episode} = https://youtube.com/shorts/${youtubeId}`;
}

/** After the audit: upload once (scheduled), set the thumbnail, tell me. Every step is safe to repeat. */
async function upload(
  state: Run,
  deps: PublishDeps,
  uploader: Uploader,
  o: { id: string; meta: Meta; mp4: string; postAt: Date; label: string; dir: string; previous?: PublishState },
): Promise<void> {
  const cfg = deps.store.cfg();
  let youtubeId = deps.store.posted.get().find((p) => p.episode === o.id)?.youtubeId;
  if (!youtubeId) {
    youtubeId = await uploader.upload({
      file: o.mp4,
      title: o.meta.title,
      description: fullDescription(o.meta),
      tags: o.meta.tags,
      publishAt: o.postAt,
      madeForKids: cfg.publish.madeForKids,
      syntheticMedia: disclosureOfRun(state).required, // E28: decided per video by the safety step (old videos: yes)
    });
    // Recorded at once: a crash after this never uploads the episode again.
    const posted = deps.store.posted.get();
    const entry = posted.find((p) => p.episode === o.id);
    if (entry) deps.store.posted.set(upsertPosted(posted, { ...entry, youtubeId }));
    state.note(`publish: uploaded ${o.id} as ${youtubeId}, scheduled for ${o.label}`);
  } else state.note(`publish: ${o.id} is already on YouTube (${youtubeId})`);

  const result: PublishState = { mode: "upload", postAt: o.postAt.toISOString(), archive: o.dir, youtubeId, thumbnail: o.previous?.thumbnail, notified: o.previous?.notified, uploadedAt: o.previous?.uploadedAt ?? deps.now().toISOString() };
  if (o.meta.cover && !result.thumbnail) {
    try {
      await uploader.setThumbnail(youtubeId, o.meta.cover);
      result.thumbnail = true;
    } catch (e) {
      state.note(`publish: thumbnail not set (${e instanceof Error ? e.message : e}); the video is still scheduled`);
    }
  }
  if (!result.notified) {
    const tg = deps.tg();
    if (tg.configured()) {
      try {
        await tg.notify(`Scheduled: ${o.meta.title} · ${o.label}\n${videoLink(youtubeId, LAYOUTS[runLayout(state, cfg)].short)}`);
        result.notified = true;
      } catch (e) {
        state.note(`publish: Telegram send failed (${e instanceof Error ? e.message : e})`);
      }
    }
  }
  state.publish = result;
  trackEvent("VideoPublished", { episode: typeof state.episode === "string" ? state.episode : undefined, mode: result.mode, layout: typeof state.layout === "string" ? state.layout : "reel" });
}

/** Only YouTube is built: every other platform in publish.platforms gets a "post by hand" note, once. */
async function otherPlatforms(state: Run, deps: PublishDeps, id: string, mp4: string): Promise<void> {
  const others = deps.store.cfg().publish.platforms.filter((p) => p.toLowerCase() !== "youtube");
  if (!others.length || (state.publish as PublishState | undefined)?.archive) return;
  const text = `Post ${id} by hand on ${others.join(", ")} (not automated): ${mp4}`;
  state.note(`publish: ${text}`);
  const tg = deps.tg();
  if (tg.configured()) await tg.notify(text).catch(() => {});
}
