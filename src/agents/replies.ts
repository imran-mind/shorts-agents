// Replies (run by `tick`): drafts replies to new comments on my last 7 videos. Posting is S7.6 and
// happens only for drafts I approve, or for every draft when reply.autoPost is true.
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { replyBatchSchema, scriptSchema, type Posted, type ReplyBatch, type ReplyDrafts } from "../lib/schemas.ts";
import { shown } from "../lib/scriptCheck.ts";
import type { Store } from "../lib/store.ts";
import type { CommentThread, Comments } from "../lib/youtube.ts";
import { runForEpisode } from "../tick.ts";

const DAY = 86_400_000;
/** Comments checked per video at most this often. */
export const CHECK_EVERY_MS = 2 * 3_600_000;
/** At most this many new comments per video per check (the rest wait for the next tick). */
export const BATCH = 20;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const hasKeyword = (text: string, keyword: string) => !!keyword && new RegExp(`(^|[^\\p{L}\\p{N}])${escape(keyword)}($|[^\\p{L}\\p{N}])`, "iu").test(text);

/** New top-level comments from the last 7 days that I haven't replied to and have no draft. */
export function newComments(threads: CommentThread[], drafts: ReplyDrafts, now: Date): CommentThread[] {
  const known = new Set(drafts.map((d) => d.commentId));
  return threads.filter(
    (t) =>
      !known.has(t.id) &&
      t.authorChannelId !== t.channelId && // my own comment
      !t.repliedBy.includes(t.channelId) && // I've already replied
      now.getTime() - Date.parse(t.publishedAt) <= 7 * DAY &&
      t.text.trim() !== "",
  );
}

/** The model's answer → drafts, with the guide rule enforced in code. Comments it left out get no draft (asked again next time). */
export function toDrafts(
  batch: ReplyBatch,
  threads: CommentThread[],
  o: { episode: string; keyword: string; guideLink: string; at: string },
): ReplyDrafts {
  const byId = new Map(threads.map((t) => [t.id, t]));
  const seen = new Set<string>();
  return batch.replies.flatMap((r): ReplyDrafts => {
    const t = byId.get(r.commentId);
    if (!t || seen.has(r.commentId)) return [];
    seen.add(r.commentId);
    const base = { commentId: t.id, episode: o.episode, videoId: t.videoId, author: t.author, comment: t.text, at: o.at };
    let draft = r.action === "reply" ? r.reply.trim() : "";
    let why = r.why;
    let kind: string = r.kind;
    if (hasKeyword(t.text, o.keyword)) {
      kind = "guide";
      if (!o.guideLink) return [{ ...base, draft: "", status: "skip" as const, kind, why: "asked for the guide, but reply.guideLink isn't set in config.json" }];
      if (!draft) draft = "Here you go:";
      if (!draft.includes(o.guideLink)) draft = `${draft} ${o.guideLink}`;
    }
    if (!draft) return [{ ...base, draft: "", status: "skip" as const, kind, why }];
    if (draft.length > 500) why = `${why} (cut to 500 characters)`;
    return [{ ...base, draft: draft.slice(0, 500), status: "draft" as const, kind, why }];
  });
}

export interface RepliesDeps {
  store: Pick<Store, "cfg" | "posted" | "replyDrafts" | "allRuns" | "runState">;
  comments: Comments | null;
  ask: typeof ask;
  now: () => Date;
}

/** Drafts replies for new comments on my last 7 posted videos. Returns lines for the console. */
export async function draftReplies(deps: RepliesDeps): Promise<string[]> {
  const { store } = deps;
  const cfg = store.cfg();
  const now = deps.now();
  const videos = store.posted
    .get()
    .filter((p) => p.youtubeId && p.postAt)
    .sort((a, b) => Date.parse(b.postAt ?? "") - Date.parse(a.postAt ?? ""))
    .slice(0, 7)
    .filter((p) => !p.commentsCheckedAt || now.getTime() - Date.parse(p.commentsCheckedAt) >= CHECK_EVERY_MS);
  if (!videos.length) return [];
  if (!deps.comments) return ["replies: no YT_API_KEY and no YouTube login: comments not checked"];

  const lines: string[] = [];
  for (const p of videos) {
    let threads: CommentThread[];
    try {
      threads = await deps.comments.threads(p.youtubeId as string);
    } catch (e) {
      lines.push(`replies: ${p.episode}: ${e instanceof Error ? e.message : e}`);
      continue;
    }
    const fresh = newComments(threads, store.replyDrafts.get(), now).slice(0, BATCH);
    if (fresh.length) {
      const run = runForEpisode(store, p.episode);
      const script = scriptSchema.safeParse(run?.script);
      const { data, usage } = await deps.ask(
        prompt("reply", {
          voice: cfg.reply.voice,
          episode: p.episode,
          title: p.title,
          script: script.success ? script.data.lines.map((l, i) => `${i}. ${shown(l)}`).join("\n") : "(not available)",
          comments: fresh.map((t) => `${t.id} | ${t.author} | ${t.text.replace(/\s+/g, " ").slice(0, 600)}`).join("\n"),
          keyword: cfg.reply.guideKeyword,
          guide_rule: cfg.reply.guideLink
            ? `Reply briefly and include this link exactly once: ${cfg.reply.guideLink}`
            : `We have no guide link yet: set action "skip" for those (why: "no guide link set").`,
        }),
        replyBatchSchema,
        { model: cfg.models.text },
      );
      run?.addCost(usage.usd, usage.ms, "replies");
      run?.save();
      const drafts = toDrafts(data, fresh, { episode: p.episode, keyword: cfg.reply.guideKeyword, guideLink: cfg.reply.guideLink, at: now.toISOString() });
      // No duplicates, even if two ticks overlap.
      const current = store.replyDrafts.get();
      const have = new Set(current.map((d) => d.commentId));
      const added = drafts.filter((d) => !have.has(d.commentId));
      store.replyDrafts.set([...current, ...added]);
      const n = added.filter((d) => d.status === "draft").length;
      lines.push(`replies: ${p.episode}: ${fresh.length} new comment${fresh.length === 1 ? "" : "s"}, ${n} draft${n === 1 ? "" : "s"} waiting for you`);
    }
    store.posted.set(store.posted.get().map((x): Posted[number] => (x.episode === p.episode ? { ...x, commentsCheckedAt: now.toISOString() } : x)));
  }
  return lines;
}
