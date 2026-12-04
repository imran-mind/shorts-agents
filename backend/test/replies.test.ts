import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { approveReply, draftReplies, hasKeyword, newComments, postable, postReplies, toDrafts, type RepliesDeps } from "../src/agents/replies.ts";
import { createStore, ROOT } from "../src/lib/store.ts";
import { parseThreads, type CommentThread, type Comments } from "../src/lib/youtube.ts";

const NOW = new Date("2026-12-07T10:00:00Z");
const ME = "UCme";
const thread = (id: string, text: string, extra: Partial<CommentThread> = {}): CommentThread => ({
  id, videoId: "vid05aaaaaa", channelId: ME, author: `@user${id}`, authorChannelId: `UC${id}`, text, publishedAt: "2026-12-06T10:00:00Z", repliedBy: [], replyCount: 0, ...extra,
});

test("parseThreads reads the API shape", () => {
  const [t] = parseThreads({
    items: [{ id: "th1", snippet: { channelId: ME, videoId: "v", totalReplyCount: 1, topLevelComment: { id: "c1", snippet: { authorDisplayName: "@a", authorChannelId: { value: "UCa" }, textOriginal: "Nice", publishedAt: "2026-12-06T00:00:00Z" } } }, replies: { comments: [{ snippet: { authorChannelId: { value: ME } } }] } }],
  });
  assert.deepEqual(t, { id: "c1", videoId: "v", channelId: ME, author: "@a", authorChannelId: "UCa", text: "Nice", publishedAt: "2026-12-06T00:00:00Z", repliedBy: [ME], replyCount: 1 });
});

test("hasKeyword matches the word, any case, not inside other words", () => {
  assert.ok(hasKeyword("guide please!", "GUIDE"));
  assert.ok(hasKeyword("Can I get the GUIDE?", "GUIDE"));
  assert.ok(!hasKeyword("guided tour", "GUIDE"));
  assert.ok(!hasKeyword("anything", ""));
});

test("newComments: skips mine, ones I replied to, known drafts and old ones", () => {
  const threads = [
    thread("1", "Is decode ever safe?"),
    thread("2", "my own", { authorChannelId: ME }),
    thread("3", "answered", { repliedBy: ["UCx", ME] }),
    thread("4", "already drafted"),
    thread("5", "old", { publishedAt: "2026-11-20T00:00:00Z" }),
  ];
  assert.deepEqual(newComments(threads, [{ commentId: "4", draft: "x", status: "draft" }], NOW).map((t) => t.id), ["1"]);
});

test("toDrafts: guide link enforced in code, skips kept, unknown ids dropped, one per comment", () => {
  const threads = [thread("1", "GUIDE"), thread("2", "spam spam"), thread("3", "Why does decode skip the check?")];
  const batch = {
    replies: [
      { commentId: "1", action: "reply" as const, kind: "guide" as const, reply: "Here's the cheat sheet!", why: "keyword" },
      { commentId: "2", action: "skip" as const, kind: "other" as const, reply: "", why: "spam" },
      { commentId: "3", action: "reply" as const, kind: "question" as const, reply: "Decode only reads the token; verify checks the signature.", why: "real question" },
      { commentId: "3", action: "reply" as const, kind: "question" as const, reply: "dup", why: "" },
      { commentId: "999", action: "reply" as const, kind: "other" as const, reply: "made up", why: "" },
    ],
  };
  const o = { episode: "e05", keyword: "GUIDE", guideLink: "https://example.com/guide", at: NOW.toISOString() };
  const d = toDrafts(batch, threads, o);
  assert.deepEqual(d.map((x) => [x.commentId, x.status, x.kind, x.draft]), [
    ["1", "draft", "guide", "Here's the cheat sheet! https://example.com/guide"],
    ["2", "skip", "other", ""],
    ["3", "draft", "question", "Decode only reads the token; verify checks the signature."],
  ]);
  const noLink = toDrafts(batch, threads, { ...o, guideLink: "" });
  assert.deepEqual([noLink[0]?.status, noLink[0]?.why], ["skip", "asked for the guide, but reply.guideLink isn't set in config.json"]);
});

function setup(t: TestContext, threads: CommentThread[], answer: unknown) {
  const root = mkdtempSync(join(tmpdir(), "shorts-replies-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  cpSync(join(ROOT, "prompts"), join(root, "prompts"), { recursive: true });
  const store = createStore(root, () => NOW);
  const run = store.runState("2026-12-04");
  Object.assign(run, { episode: "e05", script: { slug: "s", title: "T", lines: ["Your [J W T|JWT] check passes. Why?", "Decode reads; verify checks."] } });
  run.save();
  store.posted.set([{ episode: "e05", title: "Decode is not verify", youtubeId: "vid05aaaaaa", postAt: "2026-12-04T13:30:00Z" }]);
  const prompts: string[] = [];
  let reads = 0;
  const comments = { threads: async () => (reads++, threads), reply: async () => { throw new Error("must not post"); } } as unknown as Comments;
  const deps: RepliesDeps = {
    store,
    comments,
    ask: (async (p: string, schema: { parse(v: unknown): unknown }) => (prompts.push(p), { data: schema.parse(answer), usage: { usd: 0.01, ms: 1 } })) as unknown as RepliesDeps["ask"],
    now: () => NOW,
  };
  return { store, deps, prompts, reads: () => reads };
}

test("draftReplies: one batch per video, drafts saved once, checked at most every 2 hours, nothing posted", async (t) => {
  const s = setup(t, [thread("1", "Why does decode skip the check?")], {
    replies: [{ commentId: "1", action: "reply", kind: "question", reply: "Decode just reads it; verify checks the signature.", why: "question" }],
  });
  assert.deepEqual(await draftReplies(s.deps), ["replies: e05: 1 new comment, 1 draft waiting for you"]);
  assert.match(s.prompts[0] ?? "", /0\. Your JWT check passes\. Why\?/);
  assert.match(s.prompts[0] ?? "", /1 \| @user1 \| Why does decode skip the check\?/);
  assert.match(s.prompts[0] ?? "", /Friendly, short, a bit nerdy/);
  assert.deepEqual(s.store.replyDrafts.get().map((d) => [d.commentId, d.status, d.episode]), [["1", "draft", "e05"]]);
  assert.deepEqual(await draftReplies(s.deps), []); // within 2 hours: not read again
  assert.equal(s.reads(), 1);
  s.deps.now = () => new Date(NOW.getTime() + 3 * 3_600_000);
  assert.deepEqual(await draftReplies(s.deps), []); // read again: no new comments, no model call
  assert.deepEqual([s.reads(), s.prompts.length, s.store.replyDrafts.get().length], [2, 1, 1]);
});

test("draftReplies without any YouTube access says so", async (t) => {
  const s = setup(t, [], { replies: [] });
  assert.deepEqual(await draftReplies({ ...s.deps, comments: null }), ["replies: no YT_API_KEY and no YouTube login: comments not checked"]);
});

// ---------- Posting ----------

test("postable: approved only, unless autoPost", () => {
  const drafts = [
    { commentId: "a", draft: "x", status: "draft" as const },
    { commentId: "b", draft: "y", status: "approved" as const },
    { commentId: "c", draft: "", status: "skip" as const },
    { commentId: "d", draft: "z", status: "posted" as const },
  ];
  assert.deepEqual(postable(drafts, false).map((d) => d.commentId), ["b"]);
  assert.deepEqual(postable(drafts, true).map((d) => d.commentId), ["a", "b"]);
});

test("posting: autoPost off posts nothing until approved; results and failures recorded", async (t) => {
  const s = setup(t, [], { replies: [] });
  s.store.replyDrafts.set([
    { commentId: "c1", draft: "Thanks!", status: "draft", author: "@a", episode: "e05" },
    { commentId: "c2", draft: "Good point.", status: "draft", author: "@b", episode: "e05" },
  ]);
  const posted: string[] = [];
  const comments = {
    threads: async () => [],
    reply: async (parent: string, text: string) => {
      if (parent === "c2") throw new Error("YouTube reply failed (HTTP 403): comments are off");
      posted.push(`${parent}: ${text}`);
      return "reply-1";
    },
  } as unknown as Comments;
  const deps = { store: s.store, comments, now: () => NOW };
  assert.deepEqual(await postReplies(deps), []); // autoPost is false in config.json
  approveReply(s.store, "c1", "Thanks, glad it helped!");
  approveReply(s.store, "c2");
  assert.throws(() => approveReply(s.store, "zz"), /No reply draft/);
  assert.deepEqual(await postReplies({ ...deps, comments: null }), ["replies: 2 approved replies waiting: posting needs the YouTube login (run `login`)"]);
  const lines = await postReplies(deps);
  assert.deepEqual(posted, ["c1: Thanks, glad it helped!"]);
  assert.deepEqual(lines, ["replies: posted the reply to @a on e05", "replies: couldn't post the reply to @b: YouTube reply failed (HTTP 403): comments are off"]);
  assert.deepEqual(s.store.replyDrafts.get().map((d) => [d.status, d.postedId ?? d.error]), [["posted", "reply-1"], ["failed", "YouTube reply failed (HTTP 403): comments are off"]]);
  assert.deepEqual(await postReplies(deps), []); // never twice
  assert.throws(() => approveReply(s.store, "c1"), /already posted/);
});

test("redraftReply: a fresh draft for one comment, told what to avoid; skipReply", async (t) => {
  const s = setup(t, [], { replies: [{ commentId: "c1", action: "reply", kind: "question", reply: "Decode is fine for display; verify before you trust it.", why: "q" }] });
  s.store.replyDrafts.set([{ commentId: "c1", draft: "old draft", status: "failed", error: "x", episode: "e05", author: "@a", comment: "Is decode ever OK?" }]);
  const { redraftReply, skipReply } = await import("../src/agents/replies.ts");
  assert.equal(await redraftReply(s.deps, "c1"), "Decode is fine for display; verify before you trust it.");
  assert.match(s.prompts[0] ?? "", /c1 \| @a \| Is decode ever OK\?/);
  assert.match(s.prompts[0] ?? "", /different reply from this one[\s\S]*old draft/);
  assert.deepEqual([s.store.replyDrafts.get()[0]?.status, s.store.replyDrafts.get()[0]?.error], ["draft", undefined]);
  skipReply(s.store, "c1");
  assert.equal(s.store.replyDrafts.get()[0]?.status, "skip");
});
