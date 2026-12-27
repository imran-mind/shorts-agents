// E55 S55.1 (#225): the Posts list. Tab, search, order, grouping and pages are worked out on the server.
import type { AppPost, IdeaSet, PostList, PostsTab } from "../api/types.ts";
import type { Stored } from "./posts.ts";

export const PAGE_SIZE = 8;
export const TABS: PostsTab[] = ["all", "draft", "scheduled", "posted", "failed"];

const RANK = { failed: 0, draft: 1, scheduled: 2, posted: 3 } as const;
const when = (p: AppPost): string => (p.day ? `${p.day} ${Object.values(p.times).sort()[0] ?? ""}` : "");
/** Failed first, then drafts, then scheduled (soonest first), then posted (newest first). */
export const byNeed = (a: AppPost, b: AppPost): number =>
  RANK[a.status] - RANK[b.status] || (a.status === "scheduled" ? when(a).localeCompare(when(b)) : a.status === "posted" ? when(b).localeCompare(when(a)) : 0) || b.createdAt.localeCompare(a.createdAt);

const ideaTitle = (set: IdeaSet | undefined): string => (set?.idea || set?.sources[0]?.name || "An idea").slice(0, 80);

export function postList(posts: Stored<AppPost>[], sets: Stored<IdeaSet>[], o: { tab: PostsTab; q: string; page: number }): PostList {
  const live = posts.filter((p) => !p.deletedAt);
  const idea = new Map(sets.filter((s) => !s.deletedAt).map((s) => [s.id, s]));
  const q = o.q.trim().toLowerCase();
  const found = live
    .filter((p) => o.tab === "all" || p.status === o.tab)
    .filter((p) => !q || [p.title, p.setId ? idea.get(p.setId)?.idea : "", ...Object.values(p.text)].some((s) => s?.toLowerCase().includes(q)))
    .sort(byNeed);
  // Two or more posts of one idea stay together; the rest are "Other posts". A block sits where its first post would.
  const count = new Map<string, number>();
  for (const p of found) if (p.setId && idea.has(p.setId)) count.set(p.setId, (count.get(p.setId) ?? 0) + 1);
  const blocks = new Map<string, AppPost[]>();
  for (const p of found) {
    const key = p.setId && count.get(p.setId)! > 1 ? p.setId : "";
    blocks.set(key, [...(blocks.get(key) ?? []), p]);
  }
  const ordered = [...blocks.values()].flat();
  const pages = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, o.page), pages);
  const items = ordered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const ideas: PostList["ideas"] = {};
  for (const p of items) {
    const n = p.setId ? count.get(p.setId) : undefined;
    if (n && n > 1) ideas[p.setId!] = { title: ideaTitle(idea.get(p.setId!)), count: n, drafts: blocks.get(p.setId!)!.some((x) => x.status === "draft") };
  }
  return { items, ideas, total: ordered.length, page, pages, any: live.length > 0 };
}
