// E57 S57.1 (#236): once a day, each posted post's views, likes and comment counts. Never the comments themselves.
// A number a platform does not give is null ("not available"), never 0.
import type { AppPost, Delivery, PostPlatform } from "../api/types.ts";
import type { PostStore, Stored } from "./posts.ts";

export interface Numbers {
  views: number | null;
  likes: number | null;
  comments: number | null;
}
export const NONE: Numbers = { views: null, likes: null, comments: null };
/** One record for a post on a platform on a day. */
export interface NumberRecord extends Numbers {
  id: string;
  version: number;
  postId: string;
  platform: PostPlatform;
  day: string;
}
/** Reads one post by the platform's own id; NONE for a post that is gone. Throws when the platform can't be asked now. */
export type Reader = (userId: string, ref: string) => Promise<Numbers>;
export type Readers = Partial<Record<PostPlatform, Reader>>;

/** The first read comes about a day after posting; posts older than this are left as they are. */
export const FIRST_AFTER_MS = 20 * 3_600_000;
export const LAST_AFTER_MS = 90 * 86_400_000;

/** The platform's id: kept at the send, or (YouTube, X) the end of the link. */
export const refOf = (d: Delivery): string | null => d.ref ?? (d.platform === "youtube" || d.platform === "x" ? (/[\w-]+$/.exec(d.url ?? "")?.[0] ?? null) : null);

async function keep(store: PostStore, userId: string, postId: string, platform: PostPlatform, got: Numbers): Promise<void> {
  const known = Object.fromEntries(Object.entries(got).filter(([, v]) => v !== null));
  if (!Object.keys(known).length) return;
  for (let tries = 0; tries < 3; tries++) {
    const post = await store.get<AppPost>(userId, "posts", postId);
    if (!post) return;
    const deliveries = post.deliveries.map((d) => (d.platform === platform ? { ...d, ...known } : d));
    if (await store.put<AppPost>(userId, "posts", { ...(post as Stored<AppPost>), deliveries, version: post.version + 1 }, post.version)) return;
  }
}

export async function collectNumbers(store: PostStore, userIds: string[], readers: Readers, now: Date): Promise<string[]> {
  const lines: string[] = [];
  const day = now.toISOString().slice(0, 10);
  for (const userId of userIds) {
    // A platform that fails is left for the next pass; the others go on.
    const down = new Set<PostPlatform>();
    for (const post of await store.list<AppPost>(userId, "posts")) {
      if (post.deletedAt) continue;
      for (const d of post.deliveries) {
        const read = readers[d.platform];
        const ref = refOf(d);
        const age = now.getTime() - Date.parse(d.at ?? post.updatedAt);
        if (d.state !== "posted" || !read || !ref || down.has(d.platform) || age < FIRST_AFTER_MS || age > LAST_AFTER_MS) continue;
        const id = `${post.id}:${d.platform}:${day}`;
        if (await store.get<NumberRecord>(userId, "numbers", id)) continue;
        try {
          const got = await read(userId, ref);
          if (await store.put<NumberRecord>(userId, "numbers", { id, version: 1, postId: post.id, platform: d.platform, day, ...got }, 0)) await keep(store, userId, post.id, d.platform, got);
        } catch (e) {
          down.add(d.platform);
          lines.push(`numbers ${userId}: ${d.platform} failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
  }
  return lines;
}
