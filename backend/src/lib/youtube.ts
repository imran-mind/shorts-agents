// YouTube Data API v3 (read part): channels, uploads, video stats, search.
// Every response is cached for the day, and the quota units used today are counted.
import { join } from "node:path";
import { z } from "zod";
import { readJSON, store, writeJSON } from "./store.ts";
import { retrying } from "./retry.ts";

const API = "https://www.googleapis.com/youtube/v3/";
/** Google's default daily quota per project. */
export const DAILY_QUOTA = 10_000;
/** Units per call, from Google's quota table. search.list is the expensive one. */
const COST = { channels: 1, playlistItems: 1, videos: 1, search: 100 } as const;
type Endpoint = keyof typeof COST;

export interface Channel {
  id: string;
  title: string;
  handle: string | null;
  uploadsPlaylistId: string;
  subscribers: number | null; // null when the channel hides it
  videoCount: number;
}

export interface Video {
  id: string;
  url: string;
  title: string;
  channelId: string;
  channelTitle: string;
  publishedAt: string;
  seconds: number | null; // null if YouTube sent no usable duration
  views: number;
  likes: number | null; // null when hidden
  comments: number | null; // null when comments are off
}

/** Thrown before any request when YT_API_KEY isn't set. Research treats it as "no outliers today". */
export class YouTubeKeyMissing extends Error {
  override name = "YouTubeKeyMissing";
  constructor() {
    super("YouTube API key missing: add YT_API_KEY to .env (see .env.example)");
  }
}

// ---------- Pure helpers ----------

/** ISO 8601 duration ("PT1M5S", "P1DT2H") to seconds; null if it isn't one. */
export function parseDuration(iso: string): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(iso);
  if (!m || iso === "P" || iso.endsWith("T")) return null;
  const [d = 0, h = 0, min = 0, s = 0] = m.slice(1).map((v) => Number(v ?? 0));
  return d * 86_400 + h * 3_600 + min * 60 + s;
}

export const isShort = (video: Pick<Video, "seconds">, maxSeconds: number): boolean =>
  video.seconds !== null && video.seconds > 0 && video.seconds <= maxSeconds;

const count = (v: string | undefined) => (v === undefined ? null : Number(v));

const chunks = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

// ---------- Response shapes (only the fields we read) ----------

const channelsResponse = z.looseObject({
  items: z
    .array(
      z.looseObject({
        id: z.string(),
        snippet: z.looseObject({ title: z.string(), customUrl: z.string().optional() }),
        contentDetails: z.looseObject({ relatedPlaylists: z.looseObject({ uploads: z.string() }) }),
        statistics: z
          .looseObject({ subscriberCount: z.string().optional(), videoCount: z.string().optional() })
          .optional(),
      }),
    )
    .default([]),
});

const playlistItemsResponse = z.looseObject({
  nextPageToken: z.string().optional(),
  items: z.array(z.looseObject({ contentDetails: z.looseObject({ videoId: z.string() }) })).default([]),
});

const videosResponse = z.looseObject({
  items: z
    .array(
      z.looseObject({
        id: z.string(),
        snippet: z.looseObject({
          title: z.string(),
          channelId: z.string(),
          channelTitle: z.string(),
          publishedAt: z.string(),
        }),
        contentDetails: z.looseObject({ duration: z.string().default("") }),
        statistics: z
          .looseObject({
            viewCount: z.string().optional(),
            likeCount: z.string().optional(),
            commentCount: z.string().optional(),
          })
          .default({}),
      }),
    )
    .default([]),
});

const searchResponse = z.looseObject({
  items: z.array(z.looseObject({ id: z.looseObject({ videoId: z.string().optional() }) })).default([]),
});

const errorResponse = z.looseObject({
  error: z.looseObject({
    message: z.string().default(""),
    errors: z.array(z.looseObject({ reason: z.string().optional() })).default([]),
  }),
});

const cacheFile = z.looseObject({ units: z.number().default(0), responses: z.record(z.string(), z.unknown()).default({}) });

// ---------- Client ----------

export interface YouTubeDeps {
  dataDir: string;
  /** Read at call time, because .env is loaded after imports. */
  apiKey: () => string | undefined;
  today: () => string;
  fetch?: typeof fetch;
  /** E19: today's units for this user (default the project's 10,000). */
  limit?: () => number;
}

export const cachePath = (dataDir: string, date: string) => join(dataDir, "cache", `youtube-${date}.json`);

/** Quota units this project used on `date` (local), from the day's cache file. */
export function unitsUsed(dataDir: string, date: string): number {
  const path = cachePath(dataDir, date);
  return cacheFile.parse(readJSON(path, {})).units;
}

/** E19: what an upload and a custom thumbnail cost (Google's quota table). */
export const UPLOAD_UNITS = 1600;
export const THUMBNAIL_UNITS = 50;
/** E19: a user's daily share of the site's shared YouTube app, unless YT_SHARED_UNITS_PER_USER says otherwise. */
export const SHARED_UNITS_DEFAULT = 3000;

/**
 * E19: the units this user may spend today. On the site's shared app (its API key for reads, its OAuth client for
 * uploads) a user other than the owner gets a share of the one project quota; otherwise the project's full quota.
 */
export function quotaLimit(env: NodeJS.ProcessEnv, what: "read" | "write"): number {
  const shared = what === "read" ? env.SHORTS_YT_KEY === "shared" : env.SHORTS_YT_APP === "shared";
  if (!shared || env.SHORTS_OWNER === "1") return DAILY_QUOTA;
  const n = Math.floor(Number(env.YT_SHARED_UNITS_PER_USER));
  return Number.isFinite(n) && n > 0 ? Math.min(n, DAILY_QUOTA) : SHARED_UNITS_DEFAULT;
}

/** The message when a call would go over today's units (a share, or the whole project's guard). */
export function overQuota(used: number, limit: number, what: string, cost: number): string {
  return limit < DAILY_QUOTA
    ? `Today's share of YouTube is used up (${used} of ${limit} units; ${what} costs ${cost}): it resets at midnight Pacific time, or use your own Google app (Profile → Connections → YouTube → Advanced)`
    : `YouTube quota guard: ${used} of ${limit} units used today, and ${what} costs ${cost}. Try again tomorrow.`;
}

/** E19: counts `cost` units into the user's day before a call (Google counts a call even if it fails), or throws. */
export function spendUnits(dataDir: string, date: string, cost: number, limit: number, what: string): void {
  const path = cachePath(dataDir, date);
  const cache = cacheFile.parse(readJSON(path, {}));
  if (cache.units + cost > limit) throw new Error(overQuota(cache.units, limit, what, cost));
  cache.units += cost;
  writeJSON(path, cache);
}

function apiError(endpoint: Endpoint, status: number, body: unknown): Error {
  const parsed = errorResponse.safeParse(body);
  const message = parsed.data?.error.message ?? "";
  const reasons = parsed.data?.error.errors.map((e) => e.reason) ?? [];
  if (reasons.includes("quotaExceeded") || reasons.includes("dailyLimitExceeded"))
    return new Error("YouTube quota for today is used up (it resets at midnight Pacific time). Try again after that.");
  if (reasons.includes("keyInvalid") || /API key not valid/i.test(message))
    return new Error("YT_API_KEY is not valid: copy it again from Google Cloud console > Credentials");
  if (reasons.includes("accessNotConfigured") || /has not been used|is disabled/i.test(message))
    return new Error("YouTube Data API v3 isn't enabled for this Google Cloud project: enable it in the API Library");
  if (reasons.includes("ipRefererBlocked") || reasons.includes("forbidden"))
    return new Error(`YouTube refused the request (${message}): check the API key's restrictions`);
  return new Error(`YouTube ${endpoint} request failed (HTTP ${status}): ${message || "no details"}`);
}

export function createYouTube(deps: YouTubeDeps) {
  const fetchFn = deps.fetch ?? retrying(fetch);

  async function get(endpoint: Endpoint, params: Record<string, string>): Promise<unknown> {
    // The key never goes into the cache key, the cache file or an error message.
    const query = new URLSearchParams(Object.entries(params).sort(([a], [b]) => a.localeCompare(b)));
    const cacheKey = `${endpoint}?${query}`;
    const path = cachePath(deps.dataDir, deps.today());
    const cache = cacheFile.parse(readJSON(path, {}));
    if (Object.hasOwn(cache.responses, cacheKey)) return cache.responses[cacheKey];

    const key = deps.apiKey();
    if (!key) throw new YouTubeKeyMissing();
    const cost = COST[endpoint];
    const limit = deps.limit?.() ?? DAILY_QUOTA;
    if (cache.units + cost > limit) throw new Error(overQuota(cache.units, limit, endpoint, cost));

    // Google counts a request even if it fails, so count it before sending.
    cache.units += cost;
    writeJSON(path, cache);

    const response = await fetchFn(`${API}${endpoint}?${query}&key=${encodeURIComponent(key)}`);
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) throw apiError(endpoint, response.status, body);

    cache.responses[cacheKey] = body;
    writeJSON(path, cache);
    return body;
  }

  function toChannel(item: z.infer<typeof channelsResponse>["items"][number]): Channel {
    return {
      id: item.id,
      title: item.snippet.title,
      handle: item.snippet.customUrl ?? null,
      uploadsPlaylistId: item.contentDetails.relatedPlaylists.uploads,
      subscribers: count(item.statistics?.subscriberCount),
      videoCount: count(item.statistics?.videoCount) ?? 0,
    };
  }

  const CHANNEL_PARTS = "snippet,contentDetails,statistics";

  /** The channel for "@handle" (with or without the @), or null if there is none. */
  async function channelByHandle(handle: string): Promise<Channel | null> {
    const forHandle = handle.trim().startsWith("@") ? handle.trim() : `@${handle.trim()}`;
    const body = channelsResponse.parse(await get("channels", { part: CHANNEL_PARTS, forHandle }));
    const item = body.items[0];
    return item ? toChannel(item) : null;
  }

  /** The id of a channel's "uploads" playlist, or null if the channel doesn't exist. */
  async function uploadsPlaylist(channelId: string): Promise<string | null> {
    const body = channelsResponse.parse(await get("channels", { part: CHANNEL_PARTS, id: channelId }));
    return body.items[0]?.contentDetails.relatedPlaylists.uploads ?? null;
  }

  /** Ids of the newest `n` uploads, newest first (long videos included). */
  async function lastUploads(playlistId: string, n: number): Promise<string[]> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    while (ids.length < n) {
      const params: Record<string, string> = { part: "contentDetails", playlistId, maxResults: "50" };
      if (pageToken) params.pageToken = pageToken;
      let body;
      try {
        body = playlistItemsResponse.parse(await get("playlistItems", params));
      } catch (e) {
        // A channel with no uploads has no uploads playlist.
        if (e instanceof Error && /HTTP 404/.test(e.message)) return ids;
        throw e;
      }
      ids.push(...body.items.map((i) => i.contentDetails.videoId));
      pageToken = body.nextPageToken;
      if (!pageToken) break;
    }
    return ids.slice(0, n);
  }

  /** Details and stats for each id, in the order given; unknown or private videos are left out. */
  async function videoStats(ids: string[]): Promise<Video[]> {
    const unique = [...new Set(ids)];
    const found = new Map<string, Video>();
    for (const batch of chunks(unique, 50)) {
      const body = videosResponse.parse(
        await get("videos", { part: "snippet,contentDetails,statistics", id: batch.join(","), maxResults: "50" }),
      );
      for (const v of body.items)
        found.set(v.id, {
          id: v.id,
          url: `https://www.youtube.com/shorts/${v.id}`,
          title: v.snippet.title,
          channelId: v.snippet.channelId,
          channelTitle: v.snippet.channelTitle,
          publishedAt: v.snippet.publishedAt,
          seconds: parseDuration(v.contentDetails.duration),
          views: count(v.statistics.viewCount) ?? 0,
          likes: count(v.statistics.likeCount),
          comments: count(v.statistics.commentCount),
        });
    }
    return unique.flatMap((id) => found.get(id) ?? []);
  }

  /**
   * The newest `n` Shorts (up to `maxSeconds`) of an uploads playlist, newest first.
   * Reads 50 more uploads at a time, since channels mix Shorts with long videos,
   * and gives up after `maxScan` uploads.
   */
  async function lastShorts(playlistId: string, n: number, maxSeconds: number, maxScan = 200): Promise<Video[]> {
    let shorts: Video[] = [];
    for (let scan = 50; ; scan += 50) {
      const ids = await lastUploads(playlistId, Math.min(scan, maxScan)); // earlier pages come from the cache
      shorts = (await videoStats(ids)).filter((v) => isShort(v, maxSeconds));
      if (shorts.length >= n || ids.length < scan || scan >= maxScan) return shorts.slice(0, n);
    }
  }

  /**
   * Videos matching `query`, with stats. Costs 100 units, so results are cached for the day.
   * With `shorts`, asks YouTube for short videos and keeps only those up to `maxSeconds`.
   */
  async function search(
    query: string,
    opts: { shorts?: boolean; maxSeconds?: number; maxResults?: number; publishedAfter?: string } = {},
  ): Promise<Video[]> {
    const params: Record<string, string> = {
      part: "id",
      type: "video",
      q: query,
      maxResults: String(opts.maxResults ?? 50),
    };
    if (opts.shorts) params.videoDuration = "short"; // YouTube's "short" means under 4 minutes
    if (opts.publishedAfter) params.publishedAfter = opts.publishedAfter; // RFC 3339, e.g. 2026-06-08T00:00:00Z
    const body = searchResponse.parse(await get("search", params));
    const videos = await videoStats(body.items.flatMap((i) => i.id.videoId ?? []));
    const maxSeconds = opts.maxSeconds ?? 180;
    return opts.shorts ? videos.filter((v) => isShort(v, maxSeconds)) : videos;
  }

  return {
    hasKey: () => Boolean(deps.apiKey()),
    unitsUsedToday: () => unitsUsed(deps.dataDir, deps.today()),
    channelByHandle,
    uploadsPlaylist,
    lastUploads,
    videoStats,
    lastShorts,
    search,
  };
}

export type YouTube = ReturnType<typeof createYouTube>;

export const youtube = createYouTube({
  dataDir: store.dataDir,
  apiKey: () => process.env.YT_API_KEY,
  today: store.today,
  limit: () => quotaLimit(process.env, "read"),
});

// ---------- Upload (OAuth; only after the API audit passes) ----------

const UPLOAD_API = "https://www.googleapis.com/upload/youtube/v3/";

export interface UploadInput {
  file: string;
  title: string;
  description: string;
  tags: string[];
  /** Scheduled publish time; the video stays private until then. Null = a private draft with no time. */
  publishAt: Date | null;
  madeForKids: boolean;
  /** AI-generated voice or visuals that look real: disclosed to YouTube. */
  syntheticMedia: boolean;
}

/** The videos.insert body: private + publishAt is how YouTube schedules a video. */
export const insertBody = (v: UploadInput) => ({
  snippet: { title: v.title, description: v.description, tags: v.tags },
  status: {
    privacyStatus: "private",
    ...(v.publishAt ? { publishAt: v.publishAt.toISOString() } : {}),
    selfDeclaredMadeForKids: v.madeForKids,
    containsSyntheticMedia: v.syntheticMedia,
  },
});

async function uploadError(what: string, res: Response): Promise<Error> {
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[] } };
  const reasons = body.error?.errors?.map((e) => e.reason) ?? [];
  if (reasons.includes("quotaExceeded")) return new Error(`YouTube ${what}: today's quota is used up (an upload costs 1,600 units); it resets at midnight Pacific time`);
  if (reasons.includes("uploadLimitExceeded")) return new Error(`YouTube ${what}: the channel's daily upload limit is reached`);
  if (res.status === 401) return new Error(`YouTube ${what}: the connection was refused: press Connect YouTube again (Profile)`);
  if (res.status === 403 && /verif|phone/i.test(body.error?.message ?? "")) return new Error(`YouTube ${what}: ${body.error?.message} (custom thumbnails need a verified channel)`);
  return new Error(`YouTube ${what} failed (HTTP ${res.status}): ${body.error?.message ?? "no details"}`);
}

/** Resumable videos.insert and thumbnails.set, with an OAuth access token. */
/** E19: where an uploader counts its units (the user's day, and their limit). */
export interface UploadUnits {
  dataDir: string;
  today: () => string;
  limit: () => number;
}

export function createUploader(deps: { accessToken: () => Promise<string>; fetch?: typeof fetch; readFile?: (path: string) => Promise<Uint8Array<ArrayBuffer>>; units?: UploadUnits }) {
  const spend = (cost: number, what: string) => deps.units && spendUnits(deps.units.dataDir, deps.units.today(), cost, deps.units.limit(), what);
  const doFetch = deps.fetch ?? retrying(fetch); // writes only retried on 429
  const read = deps.readFile ?? (async (p: string) => new Uint8Array(await (await import("node:fs/promises")).readFile(p)));
  const auth = async () => ({ authorization: `Bearer ${await deps.accessToken()}` });
  return {
    /** Uploads the video scheduled at publishAt. Returns the video ID. */
    async upload(v: UploadInput): Promise<string> {
      spend(UPLOAD_UNITS, "an upload");
      const bytes = await read(v.file);
      const start = await doFetch(`${UPLOAD_API}videos?uploadType=resumable&part=snippet,status`, {
        method: "POST",
        headers: { ...(await auth()), "content-type": "application/json; charset=UTF-8", "x-upload-content-type": "video/mp4", "x-upload-content-length": String(bytes.length) },
        body: JSON.stringify(insertBody(v)),
      });
      if (!start.ok) throw await uploadError("upload", start);
      const session = start.headers.get("location");
      if (!session) throw new Error("YouTube upload: no upload session URL returned");
      const put = await doFetch(session, { method: "PUT", headers: { ...(await auth()), "content-type": "video/mp4" }, body: bytes });
      if (!put.ok) throw await uploadError("upload", put);
      const video = (await put.json()) as { id?: string };
      if (!video.id) throw new Error("YouTube upload: no video ID returned");
      return video.id;
    },
    async setThumbnail(videoId: string, jpg: string): Promise<void> {
      spend(THUMBNAIL_UNITS, "a thumbnail");
      const res = await doFetch(`${UPLOAD_API}thumbnails/set?videoId=${encodeURIComponent(videoId)}`, {
        method: "POST",
        headers: { ...(await auth()), "content-type": "image/jpeg" },
        body: await read(jpg),
      });
      if (!res.ok) throw await uploadError("thumbnail", res);
    },
  };
}
export type Uploader = ReturnType<typeof createUploader>;

// ---------- Analytics API (OAuth, yt-analytics.readonly) ----------

export const ANALYTICS_METRICS = ["views", "shares", "likes", "comments", "subscribersGained", "averageViewPercentage"] as const;
export type AnalyticsMetrics = Partial<Record<(typeof ANALYTICS_METRICS)[number], number>>;

/** reports.query rows → { metric: value }; null when YouTube has no data for the video yet. */
export function parseReport(body: unknown): AnalyticsMetrics | null {
  const b = body as { columnHeaders?: { name: string }[]; rows?: unknown[][] };
  const row = b.rows?.[0];
  if (!row || !b.columnHeaders) return null;
  const out: AnalyticsMetrics = {};
  b.columnHeaders.forEach((h, i) => {
    const v = Number(row[i]);
    if ((ANALYTICS_METRICS as readonly string[]).includes(h.name) && Number.isFinite(v)) out[h.name as keyof AnalyticsMetrics] = v;
  });
  return out;
}

export function createAnalytics(deps: { accessToken: () => Promise<string>; fetch?: typeof fetch }) {
  const doFetch = deps.fetch ?? retrying(fetch); // writes only retried on 429
  return {
    /** Lifetime totals for one of my videos between two dates (YYYY-MM-DD). */
    async video(videoId: string, startDate: string, endDate: string): Promise<AnalyticsMetrics | null> {
      const q = new URLSearchParams({ ids: "channel==MINE", startDate, endDate, metrics: ANALYTICS_METRICS.join(","), filters: `video==${videoId}` });
      const res = await doFetch(`https://youtubeanalytics.googleapis.com/v2/reports?${q}`, { headers: { authorization: `Bearer ${await deps.accessToken()}` } });
      if (!res.ok) throw await uploadError("analytics", res);
      return parseReport(await res.json());
    },
  };
}
export type Analytics = ReturnType<typeof createAnalytics>;

// ---------- Comments (replies agent) ----------

export interface CommentThread {
  id: string; // the top-level comment's id (reply parentId)
  videoId: string;
  channelId: string; // the video owner's channel
  author: string;
  authorChannelId?: string;
  text: string;
  publishedAt: string;
  /** Channel ids of everyone who replied (only the replies YouTube includes, up to 5). */
  repliedBy: string[];
  replyCount: number;
}

const threadsResponse = z.looseObject({
  items: z.array(
    z.looseObject({
      id: z.string(),
      snippet: z.looseObject({
        channelId: z.string().optional(),
        videoId: z.string().optional(),
        totalReplyCount: z.number().optional(),
        topLevelComment: z.looseObject({
          id: z.string(),
          snippet: z.looseObject({
            authorDisplayName: z.string().optional(),
            authorChannelId: z.looseObject({ value: z.string() }).optional(),
            textOriginal: z.string().optional(),
            textDisplay: z.string().optional(),
            publishedAt: z.string(),
          }),
        }),
      }),
      replies: z.looseObject({ comments: z.array(z.looseObject({ snippet: z.looseObject({ authorChannelId: z.looseObject({ value: z.string() }).optional() }) })) }).optional(),
    }),
  ),
  nextPageToken: z.string().optional(),
});

export function parseThreads(body: unknown): CommentThread[] {
  return threadsResponse.parse(body).items.map((t) => {
    const top = t.snippet.topLevelComment;
    return {
      id: top.id,
      videoId: t.snippet.videoId ?? "",
      channelId: t.snippet.channelId ?? "",
      author: top.snippet.authorDisplayName ?? "someone",
      authorChannelId: top.snippet.authorChannelId?.value,
      text: top.snippet.textOriginal ?? top.snippet.textDisplay ?? "",
      publishedAt: top.snippet.publishedAt,
      repliedBy: (t.replies?.comments ?? []).flatMap((c) => (c.snippet.authorChannelId ? [c.snippet.authorChannelId.value] : [])),
      replyCount: t.snippet.totalReplyCount ?? 0,
    };
  });
}

/**
 * commentThreads.list (1 unit) and comments.insert (50 units). Reading works with the API key or a
 * login; replying needs the login (youtube.force-ssl).
 */
export function createComments(deps: { apiKey: () => string | undefined; accessToken: (() => Promise<string>) | null; fetch?: typeof fetch }) {
  const doFetch = deps.fetch ?? retrying(fetch); // writes only retried on 429
  return {
    async threads(videoId: string, max = 100): Promise<CommentThread[]> {
      const q = new URLSearchParams({ part: "snippet,replies", videoId, maxResults: String(Math.min(max, 100)), order: "time", textFormat: "plainText" });
      const headers: Record<string, string> = {};
      if (deps.accessToken) headers.authorization = `Bearer ${await deps.accessToken()}`;
      else {
        const key = deps.apiKey();
        if (!key) throw new YouTubeKeyMissing();
        q.set("key", key);
      }
      const res = await doFetch(`${API}commentThreads?${q}`, { headers });
      if (res.status === 403) {
        const body = (await res.json().catch(() => ({}))) as { error?: { errors?: { reason?: string }[] } };
        if (body.error?.errors?.some((e) => e.reason === "commentsDisabled")) return [];
        throw new Error(`YouTube comments for ${videoId} failed (HTTP 403)`);
      }
      if (!res.ok) throw await uploadError("comments", res);
      return parseThreads(await res.json());
    },
    async reply(parentId: string, text: string): Promise<string> {
      if (!deps.accessToken) throw new Error("Posting replies needs the YouTube login: run `npx tsx src/cli.ts login`");
      const res = await doFetch(`${API}comments?part=snippet`, {
        method: "POST",
        headers: { authorization: `Bearer ${await deps.accessToken()}`, "content-type": "application/json" },
        body: JSON.stringify({ snippet: { parentId, textOriginal: text } }),
      });
      if (!res.ok) throw await uploadError("reply", res);
      const body = (await res.json()) as { id?: string };
      if (!body.id) throw new Error("YouTube reply: no comment ID returned");
      return body.id;
    },
  };
}
export type Comments = ReturnType<typeof createComments>;
