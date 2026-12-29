// E61 S61.4 (#263): copy old LinkedIn posts, videos, ideas and settings into the new app. Old data stays. Ids come from
// the old ids, so a second run adds nothing. What is already out is "posted"; everything else is a draft: nothing becomes
// scheduled, and nothing is sent.
import { draftsOf } from "../api/drafts.ts";
import type { AppPost, IdeaSet, LinkedInPost } from "../api/types.ts";
import { appSettings } from "./appsettings.ts";
import { runOfStory } from "./appvideo.ts";
import type { Config, Ideas, Meta, RunData } from "./schemas.ts";
import type { LinkedInStore } from "./linkedin.ts";
import { newPost, newSet, postCreateSchema, setCreateSchema, type PostStore } from "./posts.ts";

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

/** Every finished video as a post. A rejected one is kept as a deleted post, so the counts match. */
export function oldVideos(runs: RunData[]): AppPost[] {
  const byId = new Map(runs.map((r) => [r.date, r]));
  return draftsOf(runs).map((d) => {
    const run = byId.get(d.runId)!;
    const meta = run.meta as Partial<Meta> | undefined;
    const words = [meta?.description, meta?.hashtags?.join(" ")].filter(Boolean).join("\n\n").slice(0, 8000);
    const igUrl = d.instagram?.status === "published" ? d.instagram.permalink : null;
    const posted = d.status === "on-youtube" || !!igUrl;
    const made = typeof run.startedAt === "string" ? run.startedAt : `${d.date}T00:00:00.000Z`;
    const at = (run.publish as { postAt?: string } | undefined)?.postAt ?? made;
    const platforms = [...(d.status === "on-youtube" || !posted ? (["youtube"] as const) : []), ...(igUrl ? (["instagram"] as const) : [])];
    const post = newPost(postCreateSchema.parse({ kind: "video", platforms, title: d.title.slice(0, 200), text: { youtube: words }, media: d.deleted ? [] : [d.mp4], day: d.date }), new Date(made));
    const url = d.layout === "reel" ? `https://youtube.com/shorts/${d.youtubeId}` : `https://youtube.com/watch?v=${d.youtubeId}`;
    return {
      ...post,
      id: `run-${d.runId}`,
      runId: d.runId,
      createdAt: made,
      ...(posted ? { status: "posted" as const, detail: null } : {}),
      deliveries: [
        ...(d.status === "on-youtube" ? [{ platform: "youtube" as const, state: "posted" as const, url, at }] : []),
        ...(igUrl ? [{ platform: "instagram" as const, state: "posted" as const, url: igUrl, at }] : []),
      ],
      ...(d.status === "rejected" && !posted ? { deletedAt: made } : {}),
    };
  });
}

/** Ideas still waiting (or that failed): a made one is already a video. */
export function oldIdeas(ideas: Ideas, language: string): IdeaSet[] {
  return ideas
    .filter((i) => i.status !== "made" && i.status !== "making")
    .map((i) => ({ ...newSet(setCreateSchema.parse({ idea: i.text, mode: "video", kinds: ["video"], day: i.date, language }), new Date(i.added)), id: `idea-${i.id}` }));
}

export interface OldData {
  runs: RunData[];
  ideas: Ideas;
  config: Config;
  saveSettings(app: Config["app"]): Promise<unknown>;
}
export interface Count {
  old: number;
  copied: number;
  already: number;
}

/** One user's videos, ideas and settings. `write` false: only count. */
export async function migrateUser(user: string, data: OldData, to: PostStore, write: boolean): Promise<{ videos: Count; ideas: Count; settings: "copied" | "to copy" | "already there" | "nothing old" }> {
  // Videos the new app made itself belong to an idea there already.
  const sets = await to.list<IdeaSet>(user, "sets");
  const own = new Set(sets.filter((s) => s.videoAsked).map((s) => runOfStory(s, data.runs)?.date));
  const put = async (kind: "posts" | "sets", docs: (AppPost | IdeaSet)[]): Promise<Count> => {
    const count = { old: docs.length, copied: 0, already: 0 };
    for (const doc of docs) {
      if (await to.get(user, kind, doc.id)) count.already++;
      else if (!write || (await to.put(user, kind, doc, 0))) count.copied++;
    }
    return count;
  };
  const app = appSettings(data.config);
  const videos = await put("posts", oldVideos(data.runs.filter((r) => !own.has(r.date))));
  const ideas = await put("sets", oldIdeas(data.ideas, app.postLanguage));
  // Only someone who had set up a channel; what they saved in the new app is never overwritten. They skip the two first questions.
  let settings: "copied" | "to copy" | "already there" | "nothing old" = data.config.app ? "already there" : data.config.niche || data.config.audience ? "to copy" : "nothing old";
  if (write && settings === "to copy") {
    await data.saveSettings({ ...app, welcomed: true } as Config["app"]); // checked by the config schema on save
    settings = "copied";
  }
  return { videos, ideas, settings };
}
