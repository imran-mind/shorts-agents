// E36 (S36.6): the tick's LinkedIn part. For each user whose setup is done, drafts the posts that are due (their
// idea for that day, else a topic from a content pillar), at most once per day each. Runs in the tick's own process
// with each user's keys (cli.ts tickAll), so a user without YouTube gets their posts too.
import type { LinkedInPost } from "../api/types.ts";
import { newIdea, shortError, trackedLinkedIn, type LinkedInStore } from "./linkedin.ts";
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
export async function linkedinTick(raw: LinkedInStore, users: TickUser[], now: Date, after?: (userId: string, post: LinkedInPost) => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  // E44: status history on every save; the post shows "In progress" while it's written, "Failed" (with why) if it stops.
  const store = trackedLinkedIn(raw, () => now);
  for (const u of users) {
    const profile = await store.profile(u.id);
    if (!profile || profile.step !== "done") continue;
    const all = await store.posts(u.id);
    for (const due of dueDrafts(profile, all, now, u.tz)) {
      const pillarPosts = all.filter((p) => p.source === "pillar").length;
      const base: LinkedInPost = due.idea ? { ...due.idea, status: "idea", error: null } : { ...newIdea({ day: due.day, type: "auto", about: "", thoughts: "" }, now), source: "pillar" as const };
      try {
        await store.savePost(u.id, { ...base, status: "drafting", updatedAt: now.toISOString() });
        const recent = all.filter((p) => !["idea", "drafting", "failed"].includes(p.status)).slice(-10);
        const written = await writeDraft(u.writer, profile, base, recent, pillarFor(profile, pillarPosts));
        const post = u.dataDir ? await withImage(written, u.draw ?? null, u.dataDir, profile) : written;
        await store.savePost(u.id, post);
        all.push(post);
        lines.push(`linkedin ${u.id}: drafted ${post.day} (${post.type}): ${post.about}`);
        if (after) await after(u.id, post);
      } catch (e) {
        const error = `The AI couldn't write it this time: ${shortError(e)}`;
        await store.savePost(u.id, { ...base, status: "failed", error, updatedAt: now.toISOString() }).catch(() => undefined);
        lines.push(`linkedin ${u.id}: drafting ${due.day} failed: ${shortError(e)}`);
      }
    }
  }
  return lines;
}
