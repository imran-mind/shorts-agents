import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { packText, privateDue, retryPrivate, videoLink, recordPosted, run, youtubeIdFrom, type Meta, type PublishDeps, type PublishState } from "../src/agents/publish.ts";
import { cfg, createStore } from "../src/lib/store.ts";
import { markMade } from "../src/agents/strategy.ts";
import type { Telegram } from "../src/lib/telegram.ts";
import { createUploader, insertBody } from "../src/lib/youtube.ts";

const NOW = new Date("2026-12-04T10:00:00Z"); // Fri 15:30 IST
const META: Meta = { title: "Your API leaks", description: "Line one.\nLine two.", hashtags: ["#shorts", "#api"], tags: ["api", "security"], pinnedComment: "Have you checked yours?" };

function setup(t: TestContext, opts: { configured?: boolean; approved?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), "shorts-publish-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root, () => NOW);
  const config = { ...cfg(), archive: { root: "./archive" }, publish: { ...cfg().publish, notBefore: null, timezone: "Asia/Kolkata", schedule: ["Mon 19:00", "Wed 19:00", "Fri 19:00"], auditPassed: false } };
  const mp4 = join(root, "e03-api-leak.mp4");
  const cover = join(root, "e03-cover.jpg");
  writeFileSync(mp4, "video");
  writeFileSync(cover, "jpg");
  const state = store.runState("2026-12-04");
  Object.assign(state, {
    episode: "e03",
    style: "neon",
    topic: { topic: "api keys in git" },
    script: { slug: "api-leak", title: "T", lines: ["Your [A P I|API] key is public. Why?", "b"], hook: "Your [thing] is public. Why?", hookType: "Question" },
    factcheck: { pass: true },
    video: { duration: 58.6 },
    meta: { ...META, cover },
    render: { mp4, mb: 12.34 },
    approval: { episode: "e03", version: 2, status: opts.approved === false ? "asked" : "approved", channel: "telegram", history: [] },
  });
  state.save();
  const sent: string[] = [];
  const tg = { configured: () => opts.configured ?? true, notify: async (m: string) => (sent.push(m), 1) } as unknown as Telegram;
  const deps: PublishDeps = { store: { cfg: () => config, posted: store.posted, contentMap: store.contentMap }, tg: () => tg, now: () => NOW, root, uploader: () => null };
  return { root, store, state, deps, sent };
}

test("an unapproved episode is never published", async (t) => {
  const s = setup(t, { approved: false });
  await assert.rejects(run(s.state, s.deps), /e03 isn't approved: approve it on Telegram or run `approve e03`/);
  assert.deepEqual(s.store.posted.get(), []);
});

test("before the audit: archive, upload pack, posted.json slot and one set of phone messages", async (t) => {
  const s = setup(t);
  await run(s.state, s.deps);
  const p = s.state.publish as PublishState;
  assert.equal(p.mode, "pack");
  assert.equal(p.postAt, "2026-12-04T13:30:00.000Z"); // Fri 19:00 IST, today
  assert.equal(p.archive, join(s.root, "archive", "2026", "e03-api-leak"));
  for (const f of ["e03-api-leak.mp4", "e03-cover.jpg", "meta.json", "upload-pack.txt"]) assert.ok(existsSync(join(p.archive, f)), f);
  const pack = readFileSync(join(p.archive, "upload-pack.txt"), "utf8");
  for (const part of ["2. TITLE\nYour API leaks", "Line one.\nLine two.\n\n#shorts #api", "api, security", "Fri 4 Dec, 19:00 (Asia/Kolkata)", "No, it's not made for kids", "Have you checked yours?", "posted e03 <youtube link or id>"])
    assert.ok(pack.includes(part), part);
  assert.equal(s.sent.length, 4);
  assert.match(s.sent[0] ?? "", /^Upload pack ready\n[\s\S]*e03-api-leak\.mp4 · 12\.3 MB · 0:59[\s\S]*4\. Schedule: Fri 4 Dec, 19:00/);
  assert.deepEqual(s.sent.slice(1), ["Your API leaks", "Line one.\nLine two.\n\n#shorts #api\n\nTags: api, security", "Have you checked yours?"]);
  assert.deepEqual(s.store.posted.get().map((x) => [x.episode, x.postAt, x.hook, x.hookType, x.topic]), [["e03", p.postAt, "Your API key is public. Why?", "Question", "api keys in git"]]);

  // Safe twice: same slot, one posted entry, no second set of messages.
  await run(s.state, s.deps);
  assert.equal((s.state.publish as PublishState).postAt, p.postAt);
  assert.equal(s.store.posted.get().length, 1);
  assert.equal(s.sent.length, 4);
});

test("the next episode takes the next free slot", async (t) => {
  const s = setup(t);
  s.store.posted.set([{ episode: "e02", title: "x", postAt: "2026-12-04T13:30:00.000Z" }]);
  await run(s.state, s.deps);
  assert.equal((s.state.publish as PublishState).postAt, "2026-12-07T13:30:00.000Z");
});

test("without Telegram the pack is still written", async (t) => {
  const s = setup(t, { configured: false });
  await run(s.state, s.deps);
  assert.equal(s.sent.length, 0);
  assert.equal((s.state.publish as PublishState).notified, undefined);
  assert.ok(existsSync((s.state.publish as PublishState).pack ?? ""));
});

test("posted: records the YouTube ID from a link, once per video", async (t) => {
  const s = setup(t);
  assert.throws(() => recordPosted(s.store, "e03", "dQw4w9WgXcQ"), /no upload pack yet/);
  await run(s.state, s.deps);
  assert.equal(recordPosted(s.store, "e03", "https://youtube.com/shorts/dQw4w9WgXcQ?feature=share"), "Recorded e03 = https://youtube.com/shorts/dQw4w9WgXcQ");
  assert.equal(s.store.posted.get()[0]?.youtubeId, "dQw4w9WgXcQ");
  s.store.posted.set([...s.store.posted.get(), { episode: "e04", title: "y" }]);
  assert.throws(() => recordPosted(s.store, "e04", "dQw4w9WgXcQ"), /already recorded for e03/);
  assert.throws(() => recordPosted(s.store, "e03", "https://example.com"), /isn't a YouTube link/);
});

test("youtubeIdFrom understands the usual link shapes", () => {
  for (const l of ["dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1", "https://youtube.com/shorts/dQw4w9WgXcQ", "https://studio.youtube.com/video/dQw4w9WgXcQ/edit"])
    assert.equal(youtubeIdFrom(l), "dQw4w9WgXcQ", l);
  assert.equal(youtubeIdFrom("https://youtu.be/short"), null);
  assert.match(packText({ episode: "e01", meta: META, mp4: "x.mp4", postAt: NOW, timezone: "Asia/Kolkata", madeForKids: true }), /Yes, it's made for kids/);
  // S22.8: a 16:9 video's pack doesn't talk about Shorts; its link is a watch link.
  assert.match(packText({ episode: "e01", meta: META, mp4: "x.mp4", postAt: NOW, timezone: "Asia/Kolkata", madeForKids: false }), /only if Studio offers it for Shorts/);
  assert.doesNotMatch(packText({ episode: "e01", meta: META, mp4: "x.mp4", postAt: NOW, timezone: "Asia/Kolkata", madeForKids: false, short: false }), /Shorts/);
  assert.equal(videoLink("abcDEF12345", true), "https://youtube.com/shorts/abcDEF12345");
  assert.equal(videoLink("abcDEF12345", false), "https://youtube.com/watch?v=abcDEF12345");
});

// ---------- After the audit: upload ----------

function fakeYouTube(opts: { thumbnailFails?: boolean } = {}) {
  const calls: { method: string; url: string; headers: Record<string, string>; body?: unknown }[] = [];
  const f = (async (url: string | URL, init?: RequestInit) => {
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
    calls.push({ method: init?.method ?? "GET", url: String(url), headers, body: init?.body });
    const u = String(url);
    if (u.includes("/videos?uploadType=resumable")) return new Response(null, { status: 200, headers: { location: "https://upload.example/session-1" } });
    if (u === "https://upload.example/session-1") return new Response(JSON.stringify({ id: "abcDEF12345" }), { status: 200 });
    if (u.includes("/thumbnails/set"))
      return opts.thumbnailFails ? new Response(JSON.stringify({ error: { message: "The channel isn't verified" } }), { status: 403 }) : new Response("{}", { status: 200 });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  const uploader = createUploader({ accessToken: async () => "AT", fetch: f, readFile: async () => new Uint8Array([1, 2, 3]) });
  return { uploader, calls };
}

test("insertBody schedules a private video with honest flags", () => {
  const b = insertBody({ file: "x", title: "T", description: "D", tags: ["a"], publishAt: NOW, madeForKids: false, syntheticMedia: true });
  assert.deepEqual(b.status, { privacyStatus: "private", publishAt: "2026-12-04T10:00:00.000Z", selfDeclaredMadeForKids: false, containsSyntheticMedia: true });
});

test("after the audit: one resumable upload, thumbnail, 'Scheduled' message; never twice", async (t) => {
  const s = setup(t);
  const yt = fakeYouTube();
  const deps: PublishDeps = { ...s.deps, store: { ...s.deps.store, cfg: () => ({ ...s.deps.store.cfg(), publish: { ...s.deps.store.cfg().publish, auditPassed: true } }) }, uploader: () => yt.uploader };
  await run(s.state, deps);
  assert.deepEqual(yt.calls.map((c) => c.method + " " + c.url.replace(/\?.*/, "")), [
    "POST https://www.googleapis.com/upload/youtube/v3/videos",
    "PUT https://upload.example/session-1",
    "POST https://www.googleapis.com/upload/youtube/v3/thumbnails/set",
  ]);
  assert.equal(yt.calls[0]?.headers.authorization, "Bearer AT");
  assert.equal(yt.calls[0]?.headers["x-upload-content-length"], "3");
  const body = JSON.parse(String(yt.calls[0]?.body));
  assert.equal(body.snippet.description, "Line one.\nLine two.\n\n#shorts #api");
  assert.equal(body.status.publishAt, "2026-12-04T13:30:00.000Z");
  const p = s.state.publish as PublishState;
  assert.deepEqual([p.mode, p.youtubeId, p.thumbnail], ["upload", "abcDEF12345", true]);
  assert.equal(s.store.posted.get()[0]?.youtubeId, "abcDEF12345");
  assert.deepEqual(s.sent, ["Scheduled: Your API leaks · Fri 4 Dec, 19:00\nhttps://youtube.com/shorts/abcDEF12345"]);

  await run(s.state, deps); // re-run: nothing uploaded or sent again
  assert.equal(yt.calls.length, 3);
  assert.equal(s.sent.length, 1);
});

test("a failed thumbnail doesn't fail the publish; no login falls back to the pack", async (t) => {
  const s = setup(t);
  const yt = fakeYouTube({ thumbnailFails: true });
  const audit = (uploader: () => ReturnType<typeof fakeYouTube>["uploader"] | null): PublishDeps => ({
    ...s.deps,
    store: { ...s.deps.store, cfg: () => ({ ...s.deps.store.cfg(), publish: { ...s.deps.store.cfg().publish, auditPassed: true } }) },
    uploader,
  });
  await run(s.state, audit(() => yt.uploader));
  assert.equal((s.state.publish as PublishState).thumbnail, undefined);
  assert.match(s.state.log.join("\n"), /thumbnail not set \(YouTube thumbnail: The channel isn't verified \(custom thumbnails need a verified channel\)\)/);

  const s2 = setup(t);
  await run(s2.state, { ...audit(() => null), store: { ...s2.deps.store, cfg: () => ({ ...s2.deps.store.cfg(), publish: { ...s2.deps.store.cfg().publish, auditPassed: true } }) } });
  assert.equal((s2.state.publish as PublishState).mode, "pack");
  assert.match(s2.state.log.join("\n"), /no YouTube login \(run `login`\); making an upload pack instead/);
});

// ---------- Posted record and content map ----------

test("markMade: today's topic becomes made by the episode, once", () => {
  const map = [
    { topic: "api keys in git", status: "today" as const, was: "proven" as const, run: "2026-12-04", added: "x" },
    { topic: "other", status: "idea" as const, added: "x" },
  ];
  const once = markMade(map, "2026-12-04", "api keys in git", "e03", "2026-12-04");
  assert.deepEqual(once[0], { topic: "api keys in git", status: "made", episode: "e03", added: "x" });
  assert.equal(markMade(once, "2026-12-04", "api keys in git", "e03", "2026-12-04"), once);
  assert.deepEqual(markMade([], "r", "new topic", "e04", "2026-12-04"), [{ topic: "new topic", status: "made", episode: "e04", added: "2026-12-04" }]);
});

test("publish: posted entry has every field, the topic is made, other platforms get one note", async (t) => {
  const s = setup(t);
  s.store.contentMap.set([{ topic: "api keys in git", status: "today", was: "proven", run: "2026-12-04", added: "x" }]);
  const withTikTok: PublishDeps = { ...s.deps, store: { ...s.deps.store, cfg: () => ({ ...s.deps.store.cfg(), publish: { ...s.deps.store.cfg().publish, platforms: ["youtube", "tiktok"] } }) } };
  await run(s.state, withTikTok);
  const entry = s.store.posted.get()[0];
  assert.deepEqual(Object.keys(entry ?? {}).sort(), ["archive", "episode", "hook", "hookTemplate", "hookType", "postAt", "style", "title", "topic"]);
  assert.deepEqual([s.store.contentMap.get()[0]?.status, s.store.contentMap.get()[0]?.episode], ["made", "e03"]);
  assert.match(s.sent[0] ?? "", /^Post e03 by hand on tiktok \(not automated\): .*e03-api-leak\.mp4$/);
  await run(s.state, withTikTok);
  assert.equal(s.sent.filter((m) => m.startsWith("Post e03 by hand")).length, 1);
});

// ---------- Every approval: a private copy on YouTube (before the audit) ----------

test("before the audit: with the login, the approved video also goes to YouTube as private with no publish time, once", async (t) => {
  const s = setup(t);
  const yt = fakeYouTube();
  const deps: PublishDeps = { ...s.deps, uploader: () => yt.uploader };
  await run(s.state, deps);
  const p = s.state.publish as PublishState;
  assert.equal(p.mode, "pack"); // the pack still comes; the audit decides scheduled uploads
  assert.ok(existsSync(p.pack ?? ""));
  assert.equal((s.state.draft as { youtubeId: string; thumbnail: boolean }).youtubeId, "abcDEF12345");
  assert.equal((s.state.draft as { thumbnail: boolean }).thumbnail, true);
  const insert = yt.calls.find((c) => c.url.includes("/videos?uploadType=resumable"))!;
  const body = JSON.parse(String(insert.body)) as { status: { privacyStatus: string; publishAt?: string } };
  assert.equal(body.status.privacyStatus, "private");
  assert.equal(body.status.publishAt, undefined);
  assert.match(s.state.log.join("\n"), /publish: uploaded e03 as a private video abcDEF12345/);
  assert.ok(s.sent.some((m) => m === "e03 is on YouTube as a private video: https://studio.youtube.com/video/abcDEF12345/edit"));
  // Publishing again (a resumed run) never uploads twice.
  const before = yt.calls.length;
  await run(s.state, deps);
  assert.equal(yt.calls.length, before);
});

test("before the audit: no login keeps the pack and says how to get the private copy; an upload error doesn't fail publish", async (t) => {
  const s = setup(t);
  await run(s.state, s.deps);
  assert.equal((s.state.publish as PublishState).mode, "pack");
  assert.equal(s.state.draft, undefined);
  assert.match(s.state.log.join("\n"), /no YouTube login, so no private copy on YouTube yet: press Connect YouTube/);

  const s2 = setup(t);
  const broken = { upload: async () => { throw new Error("quota exceeded"); }, setThumbnail: async () => {} } as never;
  await run(s2.state, { ...s2.deps, uploader: () => broken });
  assert.equal((s2.state.publish as PublishState).mode, "pack");
  assert.match(s2.state.log.join("\n"), /private upload failed \(quota exceeded\); retry with `draft e03`/);
});

test("S19.8: the tick uploads an approved video whose private copy was skipped, once; failures stop after 3 tries", async (t) => {
  const s = setup(t);
  await run(s.state, s.deps); // not connected
  s.state.done.push("publish");
  await retryPrivate([s.state], s.deps); // still not connected: not a try
  assert.equal(s.state.privateTry, undefined);
  const yt = fakeYouTube();
  await retryPrivate([s.state], { ...s.deps, uploader: () => yt.uploader });
  assert.equal((s.store.runState("2026-12-04").draft as { youtubeId: string }).youtubeId, "abcDEF12345"); // saved
  const calls = yt.calls.length;
  await retryPrivate([s.state], { ...s.deps, uploader: () => yt.uploader, now: () => new Date(NOW.getTime() + 3_600_000) });
  assert.equal(yt.calls.length, calls);

  const s2 = setup(t);
  await run(s2.state, s2.deps);
  s2.state.done.push("publish");
  let tries = 0;
  const broken = { upload: async () => { tries++; throw new Error("quota exceeded"); }, setThumbnail: async () => {} } as never;
  await retryPrivate([s2.state], { ...s2.deps, uploader: () => broken });
  await retryPrivate([s2.state], { ...s2.deps, uploader: () => broken }); // too soon after the last try
  assert.equal(tries, 1);
  for (let i = 1; i < 6; i++) await retryPrivate([s2.state], { ...s2.deps, uploader: () => broken, now: () => new Date(NOW.getTime() + i * 1_800_000) });
  assert.equal(tries, 3);
});

test("S19.8: never uploads what isn't approved, isn't published yet, or was uploaded by hand", async (t) => {
  const s = setup(t);
  await run(s.state, s.deps);
  assert.equal(privateDue(s.state, [], NOW), false); // publish not finished
  s.state.done.push("publish");
  assert.equal(privateDue(s.state, [], NOW), true);
  assert.equal(privateDue(s.state, [{ ...s.store.posted.get()[0]!, youtubeId: "abcDEF12345" }], NOW), false);
  s.state.approval = { ...(s.state.approval as object), status: "rejected" };
  assert.equal(privateDue(s.state, [], NOW), false);
});
