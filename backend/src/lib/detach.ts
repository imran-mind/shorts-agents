// E52 S52.6 (#208): a disconnected platform gets nothing more. A post only for it goes back to Drafts, still approved;
// a post for other platforms too stays scheduled for those.
import type { AppPost, PostPlatform } from "../api/types.ts";
import type { PostStore, Stored } from "./posts.ts";

export function detached(post: AppPost, platform: PostPlatform): AppPost | null {
  if (post.status !== "scheduled" || !post.platforms.includes(platform)) return null;
  if (post.platforms.length === 1) return { ...post, status: "draft", detail: "approved", day: null, times: {} };
  const times = { ...post.times };
  delete times[platform];
  return { ...post, platforms: post.platforms.filter((p) => p !== platform), times };
}

/** The scheduled posts that lose this platform, saved; returns how many moved to Drafts. */
export async function detachPlatform(store: PostStore, userId: string, platform: PostPlatform, at: string): Promise<number> {
  let drafts = 0;
  for (const post of await store.list<Stored<AppPost> & AppPost>(userId, "posts")) {
    const next = detached(post, platform);
    if (next && (await store.put(userId, "posts", { ...next, version: post.version + 1, updatedAt: at } as Stored<AppPost> & AppPost, post.version)) && next.status === "draft") drafts++;
  }
  return drafts;
}

/** The number in the Disconnect question: scheduled posts that are only for this platform. */
export const onlyFor = (posts: AppPost[], platform: PostPlatform) => posts.filter((p) => detached(p, platform)?.status === "draft").length;
