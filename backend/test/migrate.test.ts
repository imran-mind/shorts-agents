import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppPost } from "../src/api/types.ts";
import { memoryLinkedIn, newIdea } from "../src/lib/linkedin.ts";
import { migrate, migrateUser, oldVideos, type OldData } from "../src/lib/migrate.ts";
import { ROOT, readJSON } from "../src/lib/store.ts";
import { configSchema, runDataSchema, type RunData } from "../src/lib/schemas.ts";
import { join } from "node:path";
import { memoryPosts } from "../src/lib/posts.ts";

test("E61: old LinkedIn posts are copied once; nothing gets scheduled", async () => {
  const from = memoryLinkedIn();
  const idea = newIdea({ day: "2026-01-05", type: "auto", about: "Old idea", thoughts: "words" }, new Date("2026-01-01T00:00:00Z"));
  await from.savePost("u", idea);
  await from.savePost("u", { ...idea, id: "done1", status: "posted", link: "https://www.linkedin.com/x", postedAt: "2026-01-05T09:00:00.000Z" });
  const to = memoryPosts();
  assert.deepEqual(await migrate(from, to, ["u"], false), [{ user: "u", old: 2, copied: 2, already: 0 }]);
  assert.equal((await to.list("u", "posts")).length, 0);
  await migrate(from, to, ["u"], true);
  assert.deepEqual(await migrate(from, to, ["u"], true), [{ user: "u", old: 2, copied: 0, already: 2 }]);
  const posts = await to.list<AppPost>("u", "posts");
  assert.deepEqual(posts.map((p) => p.status).sort(), ["draft", "posted"]);
});

const run = (date: string, more: object): RunData => runDataSchema.parse({ date, episode: `e${date.slice(-2)}`, render: { mp4: `${date}.mp4` }, meta: { title: date, description: "d", hashtags: ["#a"] }, ...more });
const RUNS = [
  run("2026-01-01", { publish: { mode: "api", youtubeId: "yt1", postAt: "2026-01-02T09:00:00.000Z" } }),
  run("2026-01-02", { publish: { mode: "upload" } }),
  run("2026-01-03", { approval: { status: "asked" } }),
  run("2026-01-04", { approval: { status: "approved" } }),
  run("2026-01-05", { approval: { status: "rejected" } }),
  runDataSchema.parse({ date: "2026-01-06" }), // no video
];

test("E61: each old video status becomes posted or a draft", () => {
  const posts = oldVideos(RUNS);
  assert.deepEqual(posts.map((p) => p.status), ["posted", "draft", "draft", "draft", "draft"]);
  assert.deepEqual(posts[0]!.deliveries, [{ platform: "youtube", state: "posted", url: "https://youtube.com/shorts/yt1", at: "2026-01-02T09:00:00.000Z" }]);
  assert.deepEqual(posts.map((p) => !!(p as { deletedAt?: string }).deletedAt), [false, false, false, false, true]);
  assert.equal(posts[1]!.runId, "2026-01-02");
});

test("E61: videos, ideas and settings are copied once; a dry run writes nothing", async () => {
  const to = memoryPosts();
  let saved = 0;
  const config = configSchema.parse({ ...(readJSON(join(ROOT, "config.json")) as object), niche: "AI tools", app: undefined });
  const data: OldData = {
    runs: RUNS,
    ideas: [
      { id: "a", date: "2026-02-01", text: "waiting", status: "queued", added: "2026-01-01T00:00:00.000Z" },
      { id: "b", date: "2026-02-01", text: "done", status: "made", added: "2026-01-01T00:00:00.000Z" },
    ],
    config,
    saveSettings: async (app) => void (saved++, (data.config = { ...data.config, app })),
  };
  const dry = await migrateUser("u", data, to, false);
  assert.deepEqual(dry, { videos: { old: 5, copied: 5, already: 0 }, ideas: { old: 1, copied: 1, already: 0 }, settings: "to copy" });
  assert.equal((await to.list("u", "posts")).length + (await to.list("u", "sets")).length + saved, 0);
  await migrateUser("u", data, to, true);
  assert.deepEqual(await migrateUser("u", data, to, true), { videos: { old: 5, copied: 0, already: 5 }, ideas: { old: 1, copied: 0, already: 1 }, settings: "already there" });
  assert.equal(saved, 1);
  assert.equal(data.config.app?.welcomed, true);
});
