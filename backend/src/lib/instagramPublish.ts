// Publishing a finished video to Instagram as a Reel (epic #123, story #126): the Content Publishing API in three steps
// (create a media container → wait until Instagram has fetched and processed it → publish it). One publish per video,
// ever: the saved state is the idempotency record, and a container that is still processing is resumed, never recreated.
import { InstagramError, IG_GRAPH } from "./instagram.ts";
import type { IgConnection } from "./igconnect.ts";

/** The limits Instagram documents for Reels (verify in Meta's docs before turning publishing on). */
export const IG_REEL = {
  captionChars: 2200,
  minSeconds: 3,
  maxSeconds: 15 * 60,
  /** Posts per account per rolling 24 hours through the API. */
  dailyPosts: 100,
  /** Container polling: up to this many checks, with a growing wait (ms). */
  pollTries: 30,
  pollWaitMs: 5_000,
} as const;

export type IgPublishStatus = "queued" | "publishing" | "published" | "failed";
export interface IgPublishState {
  status: IgPublishStatus;
  /** The container being processed; kept so a retry resumes it instead of making a second one. */
  containerId?: string;
  mediaId?: string;
  permalink?: string;
  attempts: number;
  at: string;
  /** A readable reason when failed. */
  error?: string;
  /** Whether trying again later can help (rate limit, outage) or not (the video or account is refused). */
  retryable?: boolean;
}

export interface IgPublishDeps {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function graph(fetchFn: typeof fetch, token: string, method: "GET" | "POST", path: string, form?: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetchFn(`${IG_GRAPH}/${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    ...(form ? { body: new URLSearchParams(form) } : {}),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: { message?: string } };
  if (!res.ok) {
    const msg = (json.error?.message ?? `HTTP ${res.status}`).slice(0, 200);
    const code = res.status === 429 || res.status >= 500 ? "RETRY" : res.status === 401 || res.status === 403 || res.status === 190 ? "AUTH" : "API";
    throw new InstagramError(`Instagram didn't accept the video (${msg})`, code);
  }
  return json;
}

/** How many posts the account may still publish through the API in the last 24 hours. */
export async function postsLeft(igUserId: string, token: string, fetchFn: typeof fetch = fetch): Promise<number> {
  const j = await graph(fetchFn, token, "GET", `${igUserId}/content_publishing_limit?fields=quota_usage,config`);
  const row = (j.data as { quota_usage?: number; config?: { quota_total?: number } }[] | undefined)?.[0];
  const used = row?.quota_usage ?? 0;
  const total = row?.config?.quota_total ?? IG_REEL.dailyPosts;
  return Math.max(0, total - used);
}

export async function createContainer(o: { igUserId: string; token: string; videoUrl: string; caption: string; isAiGenerated: boolean; fetch?: typeof fetch }): Promise<string> {
  const j = await graph(o.fetch ?? fetch, o.token, "POST", `${o.igUserId}/media`, {
    media_type: "REELS",
    video_url: o.videoUrl,
    caption: o.caption.slice(0, IG_REEL.captionChars),
    share_to_feed: "true",
    ...(o.isAiGenerated ? { is_ai_generated: "true" } : {}),
  });
  if (typeof j.id !== "string") throw new InstagramError("Instagram didn't make a container for the video", "API");
  return j.id;
}

/** E54: a picture, a carousel's child or the carousel itself. */
export async function createImageContainer(o: { igUserId: string; token: string; form: Record<string, string>; fetch?: typeof fetch }): Promise<string> {
  const j = await graph(o.fetch ?? fetch, o.token, "POST", `${o.igUserId}/media`, o.form);
  if (typeof j.id !== "string") throw new InstagramError("Instagram didn't take the picture", "API");
  return j.id;
}

/** Polls the container until Instagram says FINISHED. ERROR and EXPIRED are permanent; a timeout is retryable. */
export async function waitForContainer(o: { containerId: string; token: string; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; tries?: number }): Promise<void> {
  const sleep = o.sleep ?? sleepMs;
  for (let i = 0; i < (o.tries ?? IG_REEL.pollTries); i++) {
    const j = await graph(o.fetch ?? fetch, o.token, "GET", `${o.containerId}?fields=status_code,status`);
    const code = String(j.status_code ?? "");
    if (code === "FINISHED") return;
    if (code === "ERROR" || code === "EXPIRED") throw new InstagramError(`Instagram couldn't process the video${typeof j.status === "string" ? `: ${j.status.slice(0, 160)}` : ""}`, "API");
    await sleep(IG_REEL.pollWaitMs);
  }
  throw new InstagramError("Instagram is still processing the video: it will be tried again", "RETRY");
}

export async function publishContainer(o: { igUserId: string; token: string; containerId: string; fetch?: typeof fetch }): Promise<string> {
  const j = await graph(o.fetch ?? fetch, o.token, "POST", `${o.igUserId}/media_publish`, { creation_id: o.containerId });
  if (typeof j.id !== "string") throw new InstagramError("Instagram didn't publish the video", "API");
  return j.id;
}

export async function permalinkOf(mediaId: string, token: string, fetchFn: typeof fetch = fetch): Promise<string> {
  const j = await graph(fetchFn, token, "GET", `${mediaId}?fields=permalink`);
  return typeof j.permalink === "string" ? j.permalink : "";
}

const fail = (prior: IgPublishState | undefined, at: string, e: unknown): IgPublishState => {
  const retryable = e instanceof InstagramError ? e.code === "RETRY" : true;
  return { ...prior, status: "failed", attempts: (prior?.attempts ?? 0) + 1, at, error: e instanceof Error ? e.message : String(e), retryable };
};

/**
 * Publishes one video as a Reel. Safe to call again: a published video is returned as it is; a container already made
 * is waited for, not replaced. Never throws: the result says what happened (and whether a retry can help).
 */
export async function publishReel(o: {
  connection: IgConnection;
  videoUrl: string;
  caption: string;
  isAiGenerated: boolean;
  prior?: IgPublishState;
  deps?: IgPublishDeps;
}): Promise<IgPublishState> {
  const d = o.deps ?? {};
  const at = (d.now ?? (() => new Date()))().toISOString();
  const prior = o.prior;
  if (prior?.status === "published" && prior.mediaId) return prior; // never a second post
  const { igUserId, token } = { igUserId: o.connection.igUserId, token: o.connection.token };
  /** What to keep if it fails: the container made in this call, so the next try resumes it. */
  let carry = prior;
  try {
    if (o.connection.needsReconnect) throw new InstagramError("Instagram needs reconnecting: press Reconnect Instagram in Profile", "AUTH");
    let containerId = prior?.containerId;
    if (!containerId) {
      if ((await postsLeft(igUserId, token, d.fetch)) < 1) {
        return { ...prior, status: "failed", attempts: (prior?.attempts ?? 0) + 1, at, retryable: true, error: `Instagram's daily limit (${IG_REEL.dailyPosts} posts) is reached: it will be tried again` };
      }
      containerId = await createContainer({ igUserId, token, videoUrl: o.videoUrl, caption: o.caption, isAiGenerated: o.isAiGenerated, fetch: d.fetch });
      carry = { ...prior, status: "publishing", containerId, attempts: (prior?.attempts ?? 0) + 1, at };
    }
    await waitForContainer({ containerId, token, fetch: d.fetch, sleep: d.sleep });
    const mediaId = await publishContainer({ igUserId, token, containerId, fetch: d.fetch });
    const permalink = await permalinkOf(mediaId, token, d.fetch).catch(() => "");
    return { status: "published", containerId, mediaId, permalink, attempts: (prior?.attempts ?? 0) + 1, at };
  } catch (e) {
    return fail(carry, at, e);
  }
}

/** One publish per video at a time in this process (a second Approve click waits for the first). */
const running = new Set<string>();
export async function withPublishLock<T>(key: string, fn: () => Promise<T>): Promise<T | null> {
  if (running.has(key)) return null;
  running.add(key);
  try {
    return await fn();
  } finally {
    running.delete(key);
  }
}
