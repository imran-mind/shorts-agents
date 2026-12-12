// E36 (S36.6): the tick's LinkedIn part. For each user whose setup is done, drafts the posts that are due (their
// idea for that day, else a topic from a content pillar), at most once per day each. Runs in the tick's own process
// with each user's keys (cli.ts tickAll), so a user without YouTube gets their posts too.
import type { LinkedInPost } from "../api/types.ts";
import { newIdea, type LinkedInStore } from "./linkedin.ts";
import { withImage, type Draw } from "./liImage.ts";
import { dueDrafts, pillarFor, writeDraft, type WriterDeps } from "./linkedinWriter.ts";

export interface TickUser {
  id: string;
  tz: string;
  writer: WriterDeps;
  /** S36.11: draws Image + text pictures into the user's data folder (none without an image key). */
  draw?: Draw | null;
  dataDir?: string;
}

/** Drafts what's due for these users; one line per post (or failure). A failure never stops the other users. */
export async function linkedinTick(store: LinkedInStore, users: TickUser[], now: Date, after?: (userId: string, post: LinkedInPost) => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  for (const u of users) {
    const profile = await store.profile(u.id);
    if (!profile || profile.step !== "done") continue;
    const all = await store.posts(u.id);
    for (const due of dueDrafts(profile, all, now, u.tz)) {
      try {
        const pillarPosts = all.filter((p) => p.source === "pillar").length;
        const base = due.idea ?? { ...newIdea({ day: due.day, type: "auto", about: "", thoughts: "" }, now), source: "pillar" as const };
        const recent = all.filter((p) => p.status !== "idea").slice(-10);
        const written = await writeDraft(u.writer, profile, base, recent, pillarFor(profile, pillarPosts));
        const post = u.dataDir ? await withImage(written, u.draw ?? null, u.dataDir, profile) : written;
        await store.savePost(u.id, post);
        all.push(post);
        lines.push(`linkedin ${u.id}: drafted ${post.day} (${post.type}): ${post.about}`);
        if (after) await after(u.id, post);
      } catch (e) {
        lines.push(`linkedin ${u.id}: drafting ${due.day} failed: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
      }
    }
  }
  return lines;
}
