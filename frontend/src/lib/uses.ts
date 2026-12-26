// E47 S47.5 (#171): the line beside Continue.
import type { AppUsage, IdeaMode, PostKind } from "@contract";

const many = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const month = (day: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/** What a mode takes. A week without videos left is four posts. */
export function cost(mode: IdeaMode, videosLeft: number): { videos: number; posts: number } {
  if (mode === "video") return { videos: 1, posts: 0 };
  if (mode === "week") return { videos: videosLeft > 0 ? 1 : 0, posts: 4 };
  return { videos: 0, posts: 1 };
}

export function usesLine(u: AppUsage, mode: IdeaMode, picked: boolean): { line: string; noVideos: string | null; blocked: boolean } {
  const videos = Math.max(0, u.videos.limit - u.videos.used);
  const posts = Math.max(0, u.posts.limit - u.posts.used);
  const noVideos = videos ? null : `You have used all ${u.videos.limit} videos this month. You can still make posts. New videos start on ${month(u.renews)}.`;
  const need = cost(mode, videos);
  const blocked = need.videos > videos || need.posts > posts;
  if (!picked) return { line: "Uses nothing yet.", noVideos, blocked };
  if (need.posts > posts) return { line: `You have ${many(posts, "post")} left this month. New posts start on ${month(u.renews)}.`, noVideos, blocked };
  if (need.videos > videos) return { line: "", noVideos, blocked };
  const uses = [need.videos && many(need.videos, "video"), need.posts && many(need.posts, "post")].filter(Boolean).join(" and ");
  return { line: `Uses ${uses}. After this you have ${many(videos - need.videos, "video")} and ${many(posts - need.posts, "post")} left this month.`, noVideos, blocked };
}

/** S48.2: the same line for the kinds ticked on the Plan screen. */
export function planUse(u: AppUsage, kinds: readonly PostKind[]): { line: string; blocked: boolean } {
  const videos = Math.max(0, u.videos.limit - u.videos.used);
  const posts = Math.max(0, u.posts.limit - u.posts.used);
  const need = { videos: kinds.includes("video") ? 1 : 0, posts: kinds.filter((k) => k !== "video").length };
  if (!kinds.length) return { line: "Uses nothing yet.", blocked: false };
  if (need.posts > posts) return { line: `You have ${many(posts, "post")} left this month.`, blocked: true };
  const uses = [need.videos && many(need.videos, "video"), need.posts && many(need.posts, "post")].filter(Boolean).join(" and ");
  return { line: `Uses ${uses}. After this you have ${many(videos - need.videos, "video")} and ${many(posts - need.posts, "post")} left this month.`, blocked: need.videos > videos };
}
