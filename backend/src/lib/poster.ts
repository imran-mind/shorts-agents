// E54 S54.1 (#217): sends due posts, one platform at a time, never twice. Runs every minute in the API server.
// A send is claimed first (delivery "sending", saved on the version read), so of two workers only one sends. If a
// send stops in the middle, the platform is asked before anything is sent again.
import type { AppPost, Delivery, PostPlatform } from "../api/types.ts";
import { actionFor, RETRY_MINUTES, ShortProblem } from "./postfail.ts";
import { trackEvent } from "./events.ts";
import { instant } from "./planner.ts";
import type { PostStore, Stored } from "./posts.ts";

export interface Sender {
  /** This user can post to this platform now. */
  ready(userId: string): Promise<boolean>;
  send(userId: string, post: AppPost): Promise<{ url?: string; ref?: string }>;
  /** After a stopped send: the post if it is there, null if it surely is not, "unknown" if the platform can't say. */
  find(userId: string, post: AppPost): Promise<{ url?: string } | null | "unknown">;
}
export type Senders = Partial<Record<PostPlatform, Sender>>;

const NAMES = { youtube: "YouTube", instagram: "Instagram", linkedin: "LinkedIn", x: "X" } as const;
/** A claim older than this is from a worker that stopped. */
export const STALE_MS = 10 * 60_000;
/** A post this late is not sent without asking (a platform connected late, a server that was down). */
export const LATE_MS = 60 * 60_000;

const dueAt = (p: AppPost, platform: PostPlatform): number => (p.day && p.times[platform] ? instant(p.zone ?? "UTC", p.day, p.times[platform]!) : Infinity);
/** E61: the most one user sends to one platform in 24 hours. */
export const SENDS_PER_DAY = 25;
/** E61: users served at the same time, so a full minute doesn't make the last ones late. */
const AT_ONCE = 10;

/** When it should go now: its time, or the new try's. */
const nextAt = (p: AppPost, d: Delivery): number => (d.retryAt ? Date.parse(d.retryAt) : dueAt(p, d.platform));
const waiting = (p: AppPost, d: Delivery, now: number) => d.state === "waiting" && !d.reason && !p.byHand?.includes(d.platform) && nextAt(p, d) <= now;

/** The post's status once nothing is left to send: any failure makes it failed; what was never connected is left out. */
export function settled(post: AppPost): AppPost {
  const mine = post.deliveries.filter((d) => !post.byHand?.includes(d.platform));
  if (mine.some((d) => d.state === "sending" || (d.state === "waiting" && !d.reason))) return post;
  const failed = mine.some((d) => d.state === "failed");
  const posted = mine.some((d) => d.state === "posted");
  // Posts by hand stay until the user marks them.
  if (!failed && (!posted || post.byHand?.length)) return posted || post.byHand?.length ? post : { ...post, status: "failed" };
  return { ...post, status: failed ? "failed" : "posted" };
}

/** Saves a change to one delivery, reading again if someone saved in between. */
async function record(store: PostStore, userId: string, id: string, platform: PostPlatform, change: Partial<Delivery>, now: Date): Promise<boolean> {
  for (let tries = 0; tries < 5; tries++) {
    const post = await store.get<AppPost>(userId, "posts", id);
    if (!post) return false;
    const deliveries = post.deliveries.map((d) => (d.platform === platform ? ({ ...d, ...change } as Delivery) : d));
    const next = settled({ ...post, deliveries, updatedAt: now.toISOString() });
    if (await store.put<AppPost>(userId, "posts", { ...(next as Stored<AppPost>), version: post.version + 1 }, post.version)) return true;
  }
  return false;
}

async function one(store: PostStore, userId: string, post: AppPost, d: Delivery, senders: Senders, now: () => Date, perDay: number): Promise<string | null> {
  const sender = senders[d.platform];
  if (!sender) return null; // no sender for this platform yet: it keeps waiting
  const at = now().getTime();
  const stale = d.state === "sending" && at - Date.parse(d.at ?? post.updatedAt) > STALE_MS;
  if (!stale && !waiting(post, d, at)) return null;
  const set = (change: Partial<Delivery>) => record(store, userId, post.id, d.platform, change, now());
  const tag = `post ${userId}: ${post.id} ${d.platform}`;
  if (stale) {
    const found = await sender.find(userId, post).catch(() => "unknown" as const);
    if (found === "unknown") await set({ state: "failed", reason: `We are not sure it went out. Check ${NAMES[d.platform]} before trying again.`, action: "check" });
    else await set(found ? { state: "posted", ...found } : { state: "waiting" });
    return `${tag}: checked after a stop`;
  }
  // Claim it. A user's change or another worker since we read it wins.
  const claimed = settled({ ...post, deliveries: post.deliveries.map((x) => (x.platform === d.platform ? { ...x, state: "sending" as const, at: now().toISOString() } : x)), updatedAt: now().toISOString() });
  if (!(await store.put<AppPost>(userId, "posts", { ...(claimed as Stored<AppPost>), version: post.version + 1 }, post.version))) return null;
  if (at - nextAt(post, d) > LATE_MS) {
    await set({ state: "failed", reason: "We missed its time. Choose a new time.", action: "retry" });
    trackEvent("PostFailed", { userId, platform: d.platform, action: "late" });
    return `${tag}: too late`;
  }
  const sent = (await store.list<AppPost>(userId, "posts")).flatMap((p) => p.deliveries).filter((x) => x.platform === d.platform && x.state === "posted" && at - Date.parse(x.at ?? "") < 86_400_000).length;
  if (sent >= perDay) {
    await set({ state: "failed", reason: `You reached the limit of ${perDay} posts a day on ${NAMES[d.platform]}. Try again tomorrow.`, action: "retry" });
    trackEvent("PostFailed", { userId, platform: d.platform, action: "limit" });
    return `${tag}: over the daily limit`;
  }
  try {
    if (!(await sender.ready(userId))) {
      await set({ state: "waiting", reason: `${NAMES[d.platform]} is not connected` });
      return `${tag}: not connected`;
    }
    await set({ state: "posted", ...(await sender.send(userId, { ...claimed, version: post.version + 1 })) });
    return `${tag}: posted`;
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 200) : "It did not go out";
    const tries = d.tries ?? 0;
    if (e instanceof ShortProblem && tries < RETRY_MINUTES.length) {
      await set({ state: "waiting", tries: tries + 1, retryAt: new Date(now().getTime() + RETRY_MINUTES[tries]! * 60_000).toISOString() });
      return `${tag}: will try again`;
    }
    await set({ state: "failed", reason, action: actionFor(reason) });
    trackEvent("PostFailed", { userId, platform: d.platform, action: actionFor(reason) });
    return `${tag}: failed`;
  }
}

/** One pass over these users' scheduled posts: each user's one after another, several users at a time. */
export async function postDue(store: PostStore, userIds: string[], senders: Senders, now: () => Date = () => new Date(), stopped: () => string[] = () => [], perDay = SENDS_PER_DAY): Promise<string[]> {
  const lines: string[] = [];
  const todo = [...userIds];
  const user = async (userId: string) => {
    for (const listed of await store.list<AppPost>(userId, "posts")) {
      if (listed.deletedAt || listed.status !== "scheduled") continue;
      for (const { platform } of listed.deliveries) {
        // E61: the owner's stop switch: nothing is sent, the post stays scheduled.
        const stop = stopped();
        if (stop.includes("all") || stop.includes(platform)) continue;
        // Read again for each platform: the last send changed it, or the user did.
        const post = await store.get<AppPost>(userId, "posts", listed.id);
        if (!post || post.deletedAt || post.status !== "scheduled") break;
        const d = post.deliveries.find((x) => x.platform === platform);
        const line = d && (await one(store, userId, post, d, senders, now, perDay));
        if (line) lines.push(line);
      }
    }
  };
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      // One user's broken data doesn't stop the others.
      for (let id = todo.shift(); id !== undefined; id = todo.shift()) await user(id).catch((e: unknown) => void lines.push(`post ${id}: stopped: ${e instanceof Error ? e.name : "error"}`));
    }),
  );
  return lines;
}

/** The fake platform (MOCK_POSTING=true and tests): it only writes a record. */
export function fakeSender(sent: { userId: string; post: string }[] = []): Sender {
  const url = (id: string) => `https://example.com/posted/${id}`;
  return {
    ready: async () => true,
    send: async (userId, post) => (sent.push({ userId, post: post.id }), { url: url(post.id) }),
    find: async (userId, post) => (sent.some((s) => s.userId === userId && s.post === post.id) ? { url: url(post.id) } : null),
  };
}

/** Every minute, one pass at a time. */
export function startPoster(pass: () => Promise<string[]>, ms = 60_000): () => void {
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    pass()
      .then((lines) => lines.forEach((l) => console.log(l)))
      .catch((e: unknown) => console.error("posting failed:", e instanceof Error ? e.message : e))
      .finally(() => (busy = false));
  }, ms);
  timer.unref();
  return () => clearInterval(timer);
}
