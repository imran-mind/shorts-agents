// E61 S61.4 (#263): copy old LinkedIn posts into the new app. Old data stays. Ids come from the old ids, so a second
// run adds nothing. A post already on LinkedIn is "posted"; everything else is a draft: nothing becomes scheduled.
import type { AppPost, LinkedInPost } from "../api/types.ts";
import type { LinkedInStore } from "./linkedin.ts";
import { newPost, postCreateSchema, type PostStore } from "./posts.ts";

export function oldPost(old: LinkedInPost): AppPost {
  const text = old.versions[old.current]?.text ?? old.thoughts;
  const at = old.updatedAt;
  const post = newPost(postCreateSchema.parse({ kind: "text", title: (old.about || text).slice(0, 100), text: { linkedin: text.slice(0, 3000) }, platforms: ["linkedin"], day: old.day }), new Date(at));
  const posted = old.status === "posted";
  return { ...post, id: `li-${old.id}`, createdAt: old.createdAt, status: posted ? "posted" : "draft", deliveries: posted ? [{ platform: "linkedin", state: "posted", ...(old.link ? { url: old.link } : {}), at: old.postedAt ?? at }] : [] };
}

/** `write` false: only count. */
export async function migrate(from: LinkedInStore, to: PostStore, userIds: string[], write: boolean): Promise<{ user: string; old: number; copied: number; already: number }[]> {
  const out = [];
  for (const user of userIds) {
    const olds = await from.posts(user);
    let copied = 0;
    let already = 0;
    for (const old of olds) {
      if (await to.get<AppPost>(user, "posts", `li-${old.id}`)) already++;
      else if (!write || (await to.put(user, "posts", oldPost(old), 0))) copied++;
    }
    out.push({ user, old: olds.length, copied, already });
  }
  return out;
}
