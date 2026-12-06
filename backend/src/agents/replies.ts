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

type Comment = Pick<CommentThread, "id" | "author" | "text">;

/** The reply prompt for some comments on one of my videos. */
export function replyPrompt(
  cfg: ReturnType<Store["cfg"]>,
  p: Pick<Posted[number], "episode" | "title">,
  run: object | undefined,
  comments: Comment[],
  extra = "",
): string {
  const script = scriptSchema.safeParse((run as { script?: unknown } | undefined)?.script);
  return (
    prompt("reply", {
      voice: cfg.reply.voice,
      episode: p.episode,
      title: p.title,
      script: script.success ? script.data.lines.map((l, i) => `${i}. ${shown(l)}`).join("\n") : "(not available)",
      comments: comments.map((t) => `${t.id} | ${t.author} | ${t.text.replace(/\s+/g, " ").slice(0, 600)}`).join("\n"),
      keyword: cfg.reply.guideKeyword,
      guide_rule: cfg.reply.guideLink
        ? `Reply briefly and include this link exactly once: ${cfg.reply.guideLink}`
        : `We have no guide link yet: set action "skip" for those (why: "no guide link set").`,
    }) + extra
  );
}

/** Rewrite (the dashboard button): a fresh draft for one comment, different from the current one. */
export async function redraftReply(deps: Pick<RepliesDeps, "store" | "ask" | "now">, commentId: string): Promise<string> {
  const { store } = deps;
  const cfg = store.cfg();
  const d = store.replyDrafts.get().find((x) => x.commentId === commentId);
  if (!d) throw new Error(`No reply draft for comment ${commentId}`);
  if (d.status === "posted") throw new Error(`The reply to ${commentId} is already posted`);
  const entry = store.posted.get().find((p) => p.episode === d.episode);
  const run = d.episode ? runForEpisode(store, d.episode) : undefined;
  const comment = { id: d.commentId, author: d.author ?? "someone", text: d.comment ?? "" };
  const extra = d.draft
    ? `\n\nThe owner wants a different reply from this one; write a new one (action "reply"):\n${d.draft}`
    : `\n\nThe owner wants a reply to this comment (action "reply").`;
  const { data, usage } = await deps.ask(replyPrompt(cfg, { episode: d.episode ?? "?", title: entry?.title ?? "" }, run, [comment], extra), replyBatchSchema, {
    model: cfg.models.text,
    label: "redrafting a comment reply",
  });
  run?.addCost(usage.usd, usage.ms, "replies", usage.provider);
  run?.save();
  const thread = { ...comment, videoId: d.videoId ?? "", channelId: "", publishedAt: d.at ?? "", repliedBy: [], replyCount: 0 };
  const [fresh] = toDrafts(data, [thread], { episode: d.episode ?? "", keyword: cfg.reply.guideKeyword, guideLink: cfg.reply.guideLink, at: deps.now().toISOString() });
  if (!fresh?.draft) throw new Error("Claude suggested skipping this comment; edit the draft by hand or press Skip");
  store.replyDrafts.set(
    store.replyDrafts.get().map((x) => (x.commentId === commentId ? { ...x, draft: fresh.draft, status: "draft" as const, kind: fresh.kind, why: fresh.why, error: undefined } : x)),
  );
  return fresh.draft;
}

/** Skip (the dashboard button). */
export function skipReply(store: Pick<Store, "replyDrafts">, commentId: string): void {
  const drafts = store.replyDrafts.get();
  const d = drafts.find((x) => x.commentId === commentId);
  if (!d) throw new Error(`No reply draft for comment ${commentId}`);
  if (d.status === "posted") throw new Error(`The reply to ${commentId} is already posted`);
  store.replyDrafts.set(drafts.map((x) => (x.commentId === commentId ? { ...x, status: "skip" as const, why: "skipped by you" } : x)));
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
      const { data, usage } = await deps.ask(replyPrompt(cfg, p, run, fresh), replyBatchSchema, { model: cfg.models.text, label: `drafting replies to ${fresh.length} comments` });
      run?.addCost(usage.usd, usage.ms, "replies", usage.provider);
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

// ---------- Posting (S7.6) ----------

/** Drafts that may be posted now: ones I approved, or every draft when reply.autoPost is true. */
export const postable = (drafts: ReplyDrafts, autoPost: boolean) => drafts.filter((d) => d.status === "approved" || (autoPost && d.status === "draft"));

/** Marks a draft approved, optionally with my edited text (the dashboard's button, S8.6). */
export function approveReply(store: Pick<Store, "replyDrafts">, commentId: string, text?: string): void {
  const drafts = store.replyDrafts.get();
  const d = drafts.find((x) => x.commentId === commentId);
  if (!d) throw new Error(`No reply draft for comment ${commentId}`);
  if (d.status === "posted") throw new Error(`The reply to ${commentId} is already posted`);
  const draft = (text ?? d.draft).trim();
  if (!draft) throw new Error("The reply is empty");
  store.replyDrafts.set(drafts.map((x) => (x.commentId === commentId ? { ...x, draft, status: "approved" as const, error: undefined } : x)));
}

/** Posts every postable draft as a reply under its comment. Each result is saved at once. */
export async function postReplies(deps: { store: Pick<Store, "cfg" | "replyDrafts">; comments: Comments | null; now: () => Date }): Promise<string[]> {
  const { store } = deps;
  const ready = postable(store.replyDrafts.get(), store.cfg().reply.autoPost);
  if (!ready.length) return [];
  if (!deps.comments) return [`replies: ${ready.length} approved repl${ready.length === 1 ? "y" : "ies"} waiting: posting needs the YouTube login (run \`login\`)`];
  const lines: string[] = [];
  for (const d of ready) {
    const update = (patch: Partial<ReplyDrafts[number]>) =>
      store.replyDrafts.set(store.replyDrafts.get().map((x) => (x.commentId === d.commentId ? { ...x, ...patch } : x)));
    try {
      const postedId = await deps.comments.reply(d.commentId, d.draft);
      update({ status: "posted", postedId, postedAt: deps.now().toISOString(), error: undefined });
      lines.push(`replies: posted the reply to ${d.author ?? d.commentId} on ${d.episode ?? "?"}`);
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      update({ status: "failed", error });
      lines.push(`replies: couldn't post the reply to ${d.author ?? d.commentId}: ${error}`);
    }
  }
  return lines;
}
