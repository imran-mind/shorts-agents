import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { ChildProcess } from "node:child_process";
import { allowed, corsHeaders, createDashboard, frontendOrigins, insideRoots, isLocal, parseRange, readLogFrom } from "../src/api/server.ts";
import { maskSecret } from "../src/api/state.ts";
import { kpis, needsYou, shortRows, whatsWorking } from "../src/api/state.ts";
import { cfg, createStore, ROOT } from "../src/lib/store.ts";

test("parseRange", () => {
  assert.deepEqual(parseRange("bytes=0-99", 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange("bytes=900-", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=-100", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=0-5000", 1000), { start: 0, end: 999 });
  assert.equal(parseRange("bytes=1000-", 1000), null);
  assert.equal(parseRange("bytes=-", 1000), null);
  assert.equal(parseRange("items=0-1", 1000), null);
});

test("allowed: our host only; POSTs need our header and origin", () => {
  const h = (headers: Record<string, string>, method = "GET") => allowed({ method, headers }, 4777);
  assert.ok(h({ host: "127.0.0.1:4777" }));
  assert.ok(h({ host: "localhost:4777" }));
  assert.ok(!h({ host: "evil.example:4777" })); // DNS rebinding
  assert.ok(!h({ host: "127.0.0.1:4777" }, "POST"));
  assert.ok(h({ host: "127.0.0.1:4777", "x-shorts-dashboard": "1", origin: "http://127.0.0.1:4777" }, "POST"));
  assert.ok(!h({ host: "127.0.0.1:4777", "x-shorts-dashboard": "1", origin: "https://evil.example" }, "POST"));
});

function setup(t: TestContext, env: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "shorts-dash-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  cpSync(join(ROOT, "prompts"), join(root, "prompts"), { recursive: true });
  mkdirSync(join(root, "video", "out"), { recursive: true });
  writeFileSync(join(root, "video", "out", "e05.mp4"), Buffer.from("0123456789"));
  writeFileSync(join(root, "secret.txt"), "no");
  const store = createStore(root);
  const run = store.runState("2026-12-04");
  Object.assign(run, { episode: "e05", approval: { episode: "e05", version: 1, status: "asked", channel: "local", history: [] } });
  run.done.push("research", "cover");
  run.save();
  const children: (EventEmitter & { pid: number })[] = [];
  const spawned: string[] = [];
  const spawnCli = (args: string[]) => {
    spawned.push(args.join(" "));
    const c = Object.assign(new EventEmitter(), { pid: 100 + children.length });
    children.push(c);
    return c as unknown as ChildProcess;
  };
  const server = createDashboard({ store, root, env, spawnCli, now: () => new Date("2026-12-04T10:00:00Z") });
  return new Promise<{ base: string; children: typeof children; spawned: string[]; store: typeof store; root: string }>((done) =>
    server.listen(0, "127.0.0.1", () => {
      t.after(() => server.close());
      done({ base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, children, spawned, store, root });
    }),
  );
}

const post = (url: string) => fetch(url, { method: "POST", headers: { "x-shorts-dashboard": "1" } });

test("server: API only (no pages), state, commands (409 while one runs), approve starts a tick", async (t) => {
  const s = await setup(t);
  for (const path of ["/", "/static/core.js", "/index.html"]) {
    const r = await fetch(s.base + path);
    assert.equal(r.status, 404, path);
    assert.match((await r.json()).hint, /npm run dashboard/);
  }
  const state = await (await fetch(s.base + "/api/state")).json();
  assert.deepEqual([state.run.date, state.run.done, state.runs, state.job], ["2026-12-04", ["research", "cover"], ["2026-12-04"], null]);
  assert.ok(state.needs.some((n: string) => /e05 v1 is waiting for your approval/.test(n)));

  assert.equal((await fetch(s.base + "/api/cmd?c=plan", { method: "POST" })).status, 403); // no header
  assert.equal((await post(s.base + "/api/cmd?c=rm")).status, 400);
  assert.equal((await post(s.base + "/api/cmd?c=plan")).status, 202);
  const busy = await post(s.base + "/api/cmd?c=run");
  assert.deepEqual([busy.status, (await busy.json()).error], [409, '"plan" is still running']);
  assert.equal((await (await fetch(s.base + "/api/state")).json()).job.cmd, "plan");
  s.children[0]?.emit("exit", 0);
  const approve = await (await post(s.base + "/api/approve?ep=e05")).json();
  assert.match(approve.message, /^Approved e05 v1/);
  assert.equal(approve.tick, "started");
  assert.deepEqual(s.spawned, ["plan", "tick"]);
  const after = await (await fetch(s.base + "/api/state")).json();
  assert.deepEqual([after.run.approval.status, after.run.approval.by, after.last.cmd], ["approved", "dashboard", "plan"]);
});

test("media: only files under video/out, archive and data; range requests", async (t) => {
  const s = await setup(t);
  const full = await fetch(`${s.base}/media?p=${encodeURIComponent(join(s.root, "video", "out", "e05.mp4"))}`);
  assert.deepEqual([full.status, full.headers.get("content-type"), await full.text()], [200, "video/mp4", "0123456789"]);
  const part = await fetch(`${s.base}/media?p=video/out/e05.mp4`, { headers: { range: "bytes=2-4" } });
  assert.deepEqual([part.status, part.headers.get("content-range"), await part.text()], [206, "bytes 2-4/10", "234"]);
  assert.equal((await fetch(`${s.base}/media?p=${encodeURIComponent(join(s.root, "secret.txt"))}`)).status, 404);
  assert.equal((await fetch(`${s.base}/media?p=video/out/../../secret.txt`)).status, 404);
  assert.equal((await fetch(`${s.base}/media?p=config.json`)).status, 404);
  assert.ok(insideRoots(join(s.root, "video", "out", "e05.mp4"), [join(s.root, "video", "out")]));
});

// ---------- View model (KPIs, channel rows, what's working, needs you) ----------

const NOW = new Date("2026-12-10T10:00:00Z");
const snap = (views: number, extra = {}) => [{ day: 3, at: "x", views, source: "analytics" as const, ...extra }];
const judged = (ep: string, postAt: string, views: number, kind: "hit" | "normal" | "flop", m: number, more = {}) => ({
  episode: ep, title: ep.toUpperCase(), youtubeId: `${ep}aaaaaaaa`.slice(0, 11), postAt, stats: snap(views, { subscribersGained: 5 }),
  verdict: { kind, day: 3, views, median: 1000, multiple: m, basis: "b", at: "x" }, ...more,
});

test("shortRows: earlier Shorts first (oldest first), then mine with their result", () => {
  const posted = [
    judged("e02", "2026-12-02T13:30:00Z", 3500, "hit", 3.5, { hookType: "Myth", style: "neon" }),
    { episode: "e03", title: "E03", postAt: "2026-12-12T13:30:00Z" }, // upload pack, not uploaded
    { episode: "e04", title: "E04", youtubeId: "e04aaaaaaaa", postAt: "2026-12-14T13:30:00Z" },
  ];
  const channel = { date: "2026-12-01", median: 200, shorts: [{ id: "new", title: "Newer", views: 300, multiple: 1.5 }, { id: "old", title: "Older", views: 100, multiple: 0.5 }] };
  assert.deepEqual(shortRows(posted, channel, NOW).map((r) => [r.episode, r.title, r.views, r.result]), [
    [null, "Older", 100, "before"],
    [null, "Newer", 300, "before"],
    ["e02", "E02", 3500, "hit"],
    ["e03", "E03", null, "pack"],
    ["e04", "E04", null, "scheduled"],
  ]);
});

test("whatsWorking: average multiple and count per hook type, judged videos only", () => {
  const posted = [
    judged("e01", "2026-11-01T00:00:00Z", 1, "normal", 1, { hookType: "Question" }),
    judged("e02", "2026-11-03T00:00:00Z", 1, "hit", 3, { hookType: "Question" }),
    judged("e03", "2026-11-05T00:00:00Z", 1, "flop", 0.4, { hookType: "List" }),
    { episode: "e04", title: "", hookType: "List" },
  ];
  assert.deepEqual(whatsWorking(posted, "hookType"), [{ k: "Question", avg: 2, n: 2 }, { k: "List", avg: 0.4, n: 1 }]);
});

test("kpis and needsYou from local data", (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-kpi-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const db = createStore(root);
  const store = { ...db, cfg };
  db.posted.set([
    judged("e01", "2026-11-20T13:30:00Z", 900, "normal", 0.9),
    judged("e02", "2026-11-25T13:30:00Z", 3600, "hit", 3.6),
    judged("e03", "2026-11-28T13:30:00Z", 400, "flop", 0.4),
    judged("e04", "2026-12-02T13:30:00Z", 1100, "normal", 1.1),
    { episode: "e05", title: "E05", postAt: "2026-12-11T13:30:00Z", archive: "x" },
  ]);
  db.replyDrafts.set([{ commentId: "c", draft: "hi", status: "draft" }]);
  const k = kpis(store, NOW);
  assert.equal(k.normal.views, 1000); // median of 900, 3600, 400, 1100
  assert.equal(k.subscribers28, 20); // all four were posted within 28 days of 10 Dec
  assert.deepEqual(k.checked, { n: 4, hits: 1, flops: 1, normal: 2 });
  assert.deepEqual(k.next, { label: "Fri 11 Dec, 19:00", note: "e05, upload pack: upload by hand" });
  const needs = needsYou(store, { youtubeKey: true, youtubeLogin: false, telegram: true, googleVoice: true, fishVoice: false, sarvamVoice: false }, NOW);
  assert.ok(needs.includes("Upload e05 by hand from its upload pack, then run `posted e05 <link>`"));
  assert.ok(needs.includes("1 reply draft is waiting for you to post or skip"));
  assert.ok(needs.some((n) => /YouTube isn.t connected: press Connect YouTube/.test(n)));
});

test("replies: skip, rewrite (fresh draft from Claude), post (approves, then starts `replies`)", async (t) => {
  const s = await setup(t);
  s.store.replyDrafts.set([
    { commentId: "c1", draft: "first draft", status: "draft", episode: "e05", author: "@a", comment: "Is decode ever OK?" },
    { commentId: "c2", draft: "x", status: "draft", episode: "e05", author: "@b", comment: "spam" },
  ]);
  const body = (b: unknown) => ({ method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(b) });
  assert.equal((await (await fetch(s.base + "/api/reply?id=c2&action=skip", body({}))).json()).message, "Skipped");
  const post = await (await fetch(s.base + "/api/reply?id=c1&action=post", body({ text: "  edited by me " }))).json();
  assert.equal(post.message, "Approved: posting now");
  assert.deepEqual(s.spawned, ["replies"]);
  assert.deepEqual(s.store.replyDrafts.get().map((d) => [d.commentId, d.status, d.draft]), [["c1", "approved", "edited by me"], ["c2", "skip", "x"]]);
  const bad = await fetch(s.base + "/api/reply?id=zz&action=skip", body({}));
  assert.deepEqual([bad.status, (await bad.json()).error], [400, "No reply draft for comment zz"]);
  assert.equal((await fetch(s.base + "/api/reply?id=c1&action=boom", body({}))).status, 400);
});

test("allowed: a configured tunnel origin may press buttons; others still can't", () => {
  const post = (origin: string) => ({ method: "POST", headers: { host: "127.0.0.1:4777", "x-shorts-dashboard": "1", origin } });
  assert.equal(allowed(post("https://shorts.example.com"), 4777), false);
  assert.equal(allowed(post("https://shorts.example.com"), 4777, ["https://shorts.example.com"]), true);
  assert.equal(allowed(post("https://evil.example"), 4777, ["https://shorts.example.com"]), false);
});

test("settings: the profile dropdowns save language and length to config.json", async (t) => {
  const s = await setup(t);
  const send = (b: unknown, headers: Record<string, string> = { "x-shorts-dashboard": "1" }) =>
    fetch(`${s.base}/api/settings`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(b) });

  const ok = await send({ language: "hinglish", targetSeconds: 30 });
  assert.equal(ok.status, 200);
  assert.match(((await ok.json()) as { message: string }).message, /next new video/);
  const saved = JSON.parse(readFileSync(join(s.root, "config.json"), "utf8"));
  assert.deepEqual([saved.language, saved.script.targetSeconds, saved.script.maxRewrites], ["hinglish", 30, 2]); // other keys kept
  assert.deepEqual([s.store.cfg().language, s.store.cfg().script.targetSeconds], ["hinglish", 30]); // the cache follows

  const state = (await (await fetch(`${s.base}/api/state`)).json()) as { profile: { language: string; targetSeconds: number; lengths: number[]; format: string } };
  assert.deepEqual([state.profile.language, state.profile.targetSeconds, state.profile.lengths.length], ["hinglish", 30, 12]);
  assert.match(state.profile.format, /≈30 s explainer Short \(86–106 words\)/); // Hinglish pace: 3.2 words/s

  for (const bad of [{ targetSeconds: 25 }, { language: "tamil" }, {}, { language: "english", extra: 1 }]) {
    const r = await send(bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
  assert.equal((await send({ language: "english" }, {})).status, 403); // no dashboard header
  assert.equal(JSON.parse(readFileSync(join(s.root, "config.json"), "utf8")).language, "hinglish"); // rejected ones changed nothing
});

test("settings (E31): the editing style and caption style save, show in state and refuse unknown values", async (t) => {
  const s = await setup(t);
  const send = (b: unknown) =>
    fetch(`${s.base}/api/settings`, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(b) });
  type P = { profile: { editStyle: string; captionStyle: string | null; editStyles: { id: string }[]; captionStyles: { id: string }[] } };
  const before = ((await (await fetch(`${s.base}/api/state`)).json()) as P).profile;
  assert.equal(before.editStyle, "clean", "new users get the clean style");
  assert.equal(before.captionStyle, null);
  assert.deepEqual(before.editStyles.map((e) => e.id), ["classic", "clean", "energetic", "cinematic", "storytelling"]);
  assert.equal(before.captionStyles.length, 4);
  assert.equal((await send({ editStyle: "energetic", captionStyle: "karaoke" })).status, 200);
  assert.deepEqual([s.store.cfg().video.editStyle, s.store.cfg().video.captionStyle], ["energetic", "karaoke"]);
  assert.equal((await send({ captionStyle: null })).status, 200);
  assert.equal(s.store.cfg().video.captionStyle, null);
  assert.equal((await send({ editStyle: "wild" })).status, 400);
  assert.equal((await send({ captionStyle: "comic" })).status, 400);
});

test("recording studio (E32): limits; the upload streams to the data folder and starts `record` with checked arguments", async (t) => {
  const s = await setup(t, { OPENAI_API_KEY: "sk-test" });
  const up = (q: string, body: BodyInit, type = "video/mp4", headers: Record<string, string> = { "x-shorts-dashboard": "1" }) =>
    fetch(`${s.base}/api/recording/upload${q}`, { method: "POST", headers: { ...headers, "content-type": type }, body });
  const limits = (await (await fetch(`${s.base}/api/recording/limits`)).json()) as { maxMb: number; maxMinutes: number; types: string[]; ready: boolean };
  assert.deepEqual([limits.maxMb, limits.maxMinutes, limits.ready], [200, 10, true]);
  assert.ok(limits.types.includes("video/mp4") && limits.types.includes("audio/mpeg"));

  // Refused before anything is written: the type, the language, the style, the dashboard header.
  assert.equal((await up("", "x", "application/pdf")).status, 400);
  assert.equal((await up("?lang=fr", "x")).status, 400);
  assert.equal((await up("?style=wild", "x")).status, 400);
  assert.equal((await up("", "x", "video/mp4", {})).status, 403);
  assert.equal(s.spawned.length, 0);

  const r = await up("?lang=hi&name=" + encodeURIComponent("My talk; rm -rf $(x)") + "&style=energetic&layout=desktop", Buffer.from("fake mp4 bytes"));
  assert.equal(r.status, 202, await r.clone().text());
  assert.match(((await r.json()) as { message: string }).message, /^Uploaded \(0 MB\)\. Transcribing "My talk; rm -rf \$\(x\)"/);
  const m = /^record --upload ([a-f0-9]{16}) --lang hi --name My talk; rm -rf \$\(x\) --layout desktop --style energetic$/.exec(s.spawned.at(-1) ?? "");
  assert.ok(m, s.spawned.at(-1));
  const saved = join(s.store.dataDir, "recordings", "incoming", m[1]!, "source.mp4");
  assert.equal(readFileSync(saved, "utf8"), "fake mp4 bytes");
  // One job at a time: a second upload while it runs is refused before its body is kept.
  const busy = await up("", Buffer.from("again"));
  assert.equal(busy.status, 409);
  s.children.at(-1)!.emit("exit", 0);
});

test("recording studio (E32): no transcription key → limits say so and the upload is refused", async (t) => {
  const s = await setup(t);
  const limits = (await (await fetch(`${s.base}/api/recording/limits`)).json()) as { ready: boolean };
  assert.equal(limits.ready, false);
  const r = await fetch(`${s.base}/api/recording/upload`, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "audio/mpeg" }, body: "x" });
  assert.equal(r.status, 400);
  assert.match(((await r.json()) as { error: string }).error, /OpenAI API key/);
});

test("ideas: add by date, edit and delete waiting ones; state shows them", async (t) => {
  const s = await setup(t);
  const send = (q: string, b: unknown, headers: Record<string, string> = { "x-shorts-dashboard": "1" }) =>
    fetch(`${s.base}/api/ideas${q}`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(b) });
  const date = s.store.today();

  const add = await send("", { date, text: "What is a REST API\nWhy Docker images get big\nwhat is a rest api" });
  assert.equal(add.status, 200);
  assert.match(((await add.json()) as { message: string }).message, /Added 2 ideas .*\(1 already there\)/);
  const list = s.store.ideas.get();
  assert.deepEqual(list.map((i) => [i.text, i.status]), [["What is a REST API", "queued"], ["Why Docker images get big", "queued"]]);

  assert.equal((await send(`?action=edit&id=${list[0]!.id}`, { text: "What is a REST API, with a restaurant" })).status, 200);
  assert.equal(s.store.ideas.get()[0]!.text, "What is a REST API, with a restaurant");
  assert.equal((await send(`?action=delete&id=${list[1]!.id}`, {})).status, 200);
  assert.equal(s.store.ideas.get().length, 1);

  const state = (await (await fetch(`${s.base}/api/state`)).json()) as { ideas: { text: string }[]; today: string };
  assert.deepEqual([state.today, state.ideas.map((i) => i.text)], [date, ["What is a REST API, with a restaurant"]]);

  for (const [q, b] of [["", { date: "2026-02-30", text: "x" }], ["", { date, text: " " }], ["?action=edit&id=nope", { text: "x" }], ["?action=zap", {}]] as const)
    assert.equal((await send(q, b)).status, 400, q + JSON.stringify(b));
  assert.equal((await send("", { date, text: "sneaky" }, {})).status, 403);
  assert.equal(s.store.ideas.get().length, 1);
});

test("schedule: run mode, days, time and cap save to config ops; state says when the next day starts", async (t) => {
  const s = await setup(t);
  const send = (b: unknown) =>
    fetch(`${s.base}/api/schedule`, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(b) });

  const ok = await send({ mode: "scheduled", days: ["Fri", "Mon", "Wed"], runAt: "18:30", maxPerDay: 2 });
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as { message: string }).message, "Saved: videos Mon, Wed, Fri at 18:30, up to 2 a day");
  const saved = JSON.parse(readFileSync(join(s.root, "config.json"), "utf8")).ops;
  assert.deepEqual([saved.mode, saved.days, saved.runAt, saved.maxPerDay, saved.tickMinutes], ["scheduled", ["Mon", "Wed", "Fri"], "18:30", 2, 30]);

  const state = (await (await fetch(`${s.base}/api/state`)).json()) as { schedule: { mode: string; next: string | null; maxPerDay: number }; autorun: unknown };
  assert.deepEqual([state.schedule.mode, state.schedule.maxPerDay, state.autorun], ["scheduled", 2, null]);
  assert.ok(state.schedule.next && ["Mon", "Wed", "Fri"].includes(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(state.schedule.next).getDay()]!));

  assert.equal(((await (await send({ mode: "on-demand" })).json()) as { message: string }).message, "Saved: videos only when you press Generate");
  assert.equal(((await (await fetch(`${s.base}/api/state`)).json()) as { schedule: { next: unknown } }).schedule.next, null);

  for (const bad of [{}, { mode: "hourly" }, { days: ["Mon", "Mon"] }, { days: ["Funday"] }, { runAt: "9:15" }, { maxPerDay: 0 }, { maxPerDay: 11 }, { tickMinutes: 5 }])
    assert.equal((await send(bad)).status, 400, JSON.stringify(bad));
});

test("generate: the prompt goes to `run --new --topic` as one argument; refused while busy", async (t) => {
  const s = await setup(t);
  const send = (b: unknown, headers: Record<string, string> = { "x-shorts-dashboard": "1" }) =>
    fetch(`${s.base}/api/generate`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(b) });

  const tricky = 'What is an "AI model"?  $(rm -rf /) ; & echo';
  const r = await send({ prompt: tricky });
  assert.equal(r.status, 202);
  assert.match(((await r.json()) as { message: string }).message, /^Making a video about "What is an "AI model"\? \$\(rm -rf \/\) ; & echo"$/);
  assert.equal(s.spawned.at(-1), `run --new --topic ${tricky.replace(/\s+/g, " ")}`);
  const state = (await (await fetch(`${s.base}/api/state`)).json()) as { job: { cmd: string; topic: string } };
  assert.deepEqual([state.job.cmd, state.job.topic], ["run", tricky.replace(/\s+/g, " ")]);

  const busy = await send({});
  assert.equal(busy.status, 409);
  assert.match(((await busy.json()) as { error: string }).error, /run is still running/);
  s.children.at(-1)!.emit("exit", 0);

  assert.equal((await send({})).status, 202);
  assert.equal(s.spawned.at(-1), "run --new"); // empty prompt: the AI picks
  s.children.at(-1)!.emit("exit", 0);

  // E22: this video's layout goes to `--layout`; an unknown one is refused before anything starts.
  assert.equal((await send({ prompt: "DNS", layout: "square" })).status, 400);
  assert.equal((await send({ prompt: "DNS", layout: "desktop" })).status, 202);
  assert.equal(s.spawned.at(-1), "run --new --topic DNS --layout desktop");
  s.children.at(-1)!.emit("exit", 0);

  // E23: "Write with" goes to `--writer provider:model`; a model the config doesn't offer is refused.
  assert.equal((await send({ prompt: "DNS", writer: { provider: "claude", model: "gpt-9" } })).status, 400);
  assert.equal((await send({ prompt: "DNS", writer: { provider: "nope", model: "x" } })).status, 400);
  assert.equal((await send({ prompt: "DNS", writer: { provider: "claude", model: "sonnet" } })).status, 202);
  assert.equal(s.spawned.at(-1), "run --new --topic DNS --writer claude:sonnet");
  s.children.at(-1)!.emit("exit", 0);

  // A scheduled autorun in progress also blocks it.
  writeFileSync(join(s.store.dataDir, "autorun.lock"), JSON.stringify({ pid: process.pid, date: "2026-12-04", log: "", started: "" }));
  const auto = await send({ prompt: "x" });
  assert.equal(auto.status, 409);
  assert.match(((await auto.json()) as { error: string }).error, /autorun \(2026-12-04's scheduled videos\)/);
  rmSync(join(s.store.dataDir, "autorun.lock"));

  assert.equal((await send({ prompt: "x".repeat(301) })).status, 400);
  assert.equal((await send({ prompt: "x" }, {})).status, 403);
});

test("videos (E25): each started video with its own state; Retry goes on with that run", async (t) => {
  const s = await setup(t);
  const H = { "x-shorts-dashboard": "1" };
  const failed = s.store.runState("2026-12-04-5");
  Object.assign(failed, { done: ["research", "hooks"], failed: "strategy", requestedTopic: "DNS" });
  failed.save();
  const list = (await (await fetch(`${s.base}/api/videos`)).json()) as { videos: { runId: string; state: string; stage: string }[]; counts: Record<string, number> };
  const row = list.videos.find((v) => v.runId === "2026-12-04-5");
  assert.deepEqual([row?.state, row?.stage], ["failed", "Failed at picking the topic"]);
  assert.equal(list.counts.failed >= 1, true);

  assert.equal((await fetch(`${s.base}/api/retry?run=2026-01-01`, { method: "POST", headers: H })).status, 404);
  const r = await fetch(`${s.base}/api/retry?run=2026-12-04-5`, { method: "POST", headers: H });
  assert.equal(r.status, 202);
  assert.equal(s.spawned.at(-1), "run --run 2026-12-04-5");
  assert.equal((await fetch(`${s.base}/api/retry?run=2026-12-04-5`, { method: "POST" })).status, 403);
  s.children.at(-1)!.emit("exit", 0);
});

test("retry (E33, issue #45): preview, resume reuses finished steps, redo from a step, start over, lock and cap", async (t) => {
  const s = await setup(t);
  const H = { "x-shorts-dashboard": "1" };
  const id = "2026-12-04-5";
  const run = s.store.runState(id);
  const voiceFile = join(s.store.dataDir, "voice-check.bin");
  writeFileSync(voiceFile, "voice");
  Object.assign(run, {
    done: ["research", "hooks", "strategy", "script", "factcheck", "safety", "review", "style"],
    failed: "video",
    costs: [{ step: "video", usd: 0.2, ms: 1000 }],
    checkpoints: { style: { status: "ok", attempts: 1, startedAt: "x", finishedAt: "x", ms: 1, costUsd: 0, fingerprint: "f", files: [{ path: voiceFile, size: 5, sha256: "" }] } },
  });
  run.save();
  const plan = async (q: string) => (await (await fetch(`${s.base}/api/retry/plan?run=${id}${q}`)).json()) as Record<string, unknown>;
  const p = await plan("");
  assert.deepEqual([p.from, p.fromLabel, p.legacy], ["video", "Video", false]);
  assert.deepEqual(p.reused, ["Research", "Hooks", "Topic", "Script", "Fact check", "Safety check", "Script review", "Style"]);
  assert.deepEqual(p.rerun, ["Video", "Render", "Cover"]);
  assert.equal(p.estimateUsd as number >= 0.2, true);

  // A finished step's saved file is gone: the retry starts there instead.
  rmSync(voiceFile);
  const q = await plan("");
  assert.deepEqual([q.from, q.missing], ["style", ["Style"]]);

  // Redo from a finished step; a step that isn't finished can't be picked.
  assert.equal((await fetch(`${s.base}/api/retry/plan?run=${id}&mode=from&step=cover`)).status, 400);
  assert.deepEqual((await plan("&mode=from&step=script")).rerun, ["Script", "Fact check", "Safety check", "Script review", "Style", "Video", "Render", "Cover"]);
  assert.equal((await plan("&mode=restart")).from, "research");

  const r = await fetch(`${s.base}/api/retry?run=${id}&mode=from&step=script`, { method: "POST", headers: H });
  assert.equal(r.status, 202);
  assert.match(((await r.json()) as { message: string }).message, /Retrying from Script/);
  assert.equal(s.spawned.at(-1), `run --run ${id}`);
  const after = s.store.runState(id);
  assert.deepEqual([after.done, after.failed, after.retries], [["research", "hooks", "strategy"], null, 1]);
  // A second click while it runs: one run only.
  assert.equal((await fetch(`${s.base}/api/retry?run=${id}`, { method: "POST", headers: H })).status, 409);
  s.children.at(-1)!.emit("exit", 1);

  // Start over keeps the video (no new run, no quota) and clears what the steps made.
  const before = s.store.allRuns().length;
  const o = await fetch(`${s.base}/api/retry?run=${id}&mode=restart`, { method: "POST", headers: H });
  assert.equal(o.status, 202);
  assert.equal(s.store.allRuns().length, before);
  assert.deepEqual([s.store.runState(id).done, s.store.runState(id).retries], [[], 2]);
  s.children.at(-1)!.emit("exit", 1);

  // The cap: after MAX_RETRIES the user is told to start a new video or contact support.
  const capped = s.store.runState(id);
  capped.retries = 5;
  capped.save();
  const c = await fetch(`${s.base}/api/retry?run=${id}`, { method: "POST", headers: H });
  assert.equal(c.status, 429);
  assert.match(((await c.json()) as { error: string }).error, /contact support/);
  assert.equal((await fetch(`${s.base}/api/retry?run=${id}&mode=sideways`, { method: "POST", headers: H })).status, 400);
});

test("script review and channel health (E28): approve as written or edited; health from the run files", async (t) => {
  const s = await setup(t);
  const H = { "x-shorts-dashboard": "1", "content-type": "application/json" };
  const review = (id: string, body: unknown, h: Record<string, string> = H) => fetch(`${s.base}/api/review?run=${id}`, { method: "POST", headers: h, body: JSON.stringify(body) });
  const run = s.store.runState("2026-12-04-5");
  Object.assign(run, {
    done: ["research", "hooks", "strategy", "script", "factcheck", "safety"],
    current: "review",
    failed: null,
    angle: "I lost a day to a DNS typo",
    script: { slug: "dns", title: "DNS", lines: ["What is DNS?", "It's the phone book.", "Now you know DNS."], words: 9 },
    review: { status: "waiting", at: "2026-12-04T10:00:00Z" },
    safety: {
      verdict: "review", at: "x", factors: [{ id: "review", level: "warn", text: "Not reviewed yet" }],
      similarity: { score: 10, closest: null, similarCount: 0, repeats: [] }, disclosure: { required: true, reasons: ["AI voice"] },
      classification: { sensitive: "none", givesAdvice: false, distressing: false, clickbait: false, notes: [] },
      ai: { voice: "synthetic", script: true, visuals: "generated" },
    },
  });
  run.save();

  // The list shows it waiting for you (under In progress).
  const list = (await (await fetch(`${s.base}/api/videos`)).json()) as { videos: { runId: string; state: string; safety: string | null }[] };
  assert.deepEqual(list.videos.filter((v) => v.runId === "2026-12-04-5").map((v) => [v.state, v.safety]), [["review", "review"]]);

  assert.equal((await review("2026-01-01", {})).status, 404);
  // Approved as written: nothing is checked again, and the safety score counts the review.
  assert.equal((await review("2026-12-04-5", {})).status, 202);
  assert.equal(s.spawned.at(-1), "run --run 2026-12-04-5");
  const after = s.store.runState("2026-12-04-5");
  assert.deepEqual([(after.review as { status: string; editedPct: number }).status, (after.review as { editedPct: number }).editedPct], ["approved", 0]);
  assert.equal(after.done.includes("safety"), true);
  const factor = (after.safety as { factors: { id: string; level: string }[] }).factors.find((f) => f.id === "review");
  assert.equal(factor?.level, "ok");
  s.children.at(-1)!.emit("exit", 0);

  // Health: one video with the creator's angle and review.
  const h = (await (await fetch(`${s.base}/api/health`)).json()) as { videos: number; humanInputPct: number };
  assert.ok(h.videos >= 1);
  assert.ok(h.humanInputPct > 0);
});

test("script review (E28): an edited script is checked again; a bad body or a run not waiting is refused", async (t) => {
  const s = await setup(t);
  const H = { "x-shorts-dashboard": "1", "content-type": "application/json" };
  const review = (body: unknown, h: Record<string, string> = H) => fetch(`${s.base}/api/review?run=2026-12-04-5`, { method: "POST", headers: h, body: JSON.stringify(body) });
  const run = s.store.runState("2026-12-04-5");
  Object.assign(run, {
    done: ["research", "hooks", "strategy", "script", "factcheck", "safety"],
    failed: null,
    script: { slug: "dns", title: "DNS", lines: ["What is DNS?", "It's the phone book.", "Now you know DNS."], words: 9 },
    review: { status: "waiting", at: "2026-12-04T10:00:00Z" },
  });
  run.save();
  assert.equal((await review({ lines: [] })).status, 400);
  assert.equal((await review({ lines: ["ok", ""] })).status, 400);
  assert.equal((await review({ lines: ["x".repeat(301)] })).status, 400);
  assert.equal((await review({ lines: ["What is DNS?"] }, { "content-type": "application/json" })).status, 403);

  const r = await review({ lines: ["What is DNS, really?", "It's  the internet's phone book.", "Now you know DNS."] });
  assert.equal(r.status, 202);
  assert.equal(s.spawned.at(-1), "run --run 2026-12-04-5");
  const after = s.store.runState("2026-12-04-5");
  assert.deepEqual((after.script as { lines: string[] }).lines, ["What is DNS, really?", "It's the internet's phone book.", "Now you know DNS."]);
  assert.equal((after.review as { status: string }).status, "approved");
  assert.ok(((after.review as { editedPct: number }).editedPct ?? 0) > 0);
  assert.deepEqual(after.done, ["research", "hooks", "strategy", "script"]); // fact-checked and safety-checked again
  s.children.at(-1)!.emit("exit", 0);

  // Not waiting any more: refused.
  assert.equal((await review({})).status, 400);
});

test("channel health (E28): GET /api/health counts the last 30 days of checked videos", async (t) => {
  const s = await setup(t);
  const h = (await (await fetch(`${s.base}/api/health`)).json()) as { days: number; videos: number; warnings: string[]; humanInputPct: number };
  assert.equal(h.days, 30);
  assert.equal(typeof h.videos, "number");
  assert.ok(Array.isArray(h.warnings));
});

test("readLogFrom: from an offset, at most the last 64 KB, and again from 0 when the log got shorter", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "shorts-log-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const f = join(dir, "x.log");
  assert.deepEqual(readLogFrom(f, 0), { text: "", next: 0, reset: false }); // not written yet
  writeFileSync(f, "> research\n  research: 3 outliers\n");
  const a = readLogFrom(f, 0);
  assert.deepEqual([a.text, a.reset], ["> research\n  research: 3 outliers\n", false]);
  writeFileSync(f, "> research\n  research: 3 outliers\n> hooks\n");
  assert.deepEqual(readLogFrom(f, a.next), { text: "> hooks\n", next: a.next + 8, reset: false });
  writeFileSync(f, "new\n");
  assert.deepEqual(readLogFrom(f, a.next), { text: "new\n", next: 4, reset: true });
  writeFileSync(f, "x".repeat(70_000));
  const big = readLogFrom(f, 0);
  assert.deepEqual([big.text.length, big.next, big.reset], [65_536, 70_000, true]);
});

test("log: streams the running job's output, then shows it as finished", async (t) => {
  const s = await setup(t);
  const log = () => fetch(`${s.base}/api/log?since=${next}&source=${source}`).then((r) => r.json() as Promise<{ text: string; next: number; live: boolean; source: string; title: string; reset: boolean }>);
  let next = 0;
  let source = "";
  assert.equal((await log()).title, "nothing has run yet");

  assert.equal((await fetch(`${s.base}/api/generate`, { method: "POST", headers: { "x-shorts-dashboard": "1" }, body: JSON.stringify({ prompt: "DNS" }) })).status, 202);
  const file = join(s.store.dataDir, "logs", "dashboard-run.log");
  writeFileSync(file, "Run 2026-12-04-2\n> research\n");
  let b = await log();
  assert.deepEqual([b.text, b.live, b.source, b.title, b.reset], ["Run 2026-12-04-2\n> research\n", true, "dashboard-run.log", "run · DNS", true]);
  ({ next, source } = b);
  writeFileSync(file, "Run 2026-12-04-2\n> research\n> hooks\n");
  b = await log();
  assert.deepEqual([b.text, b.reset], ["> hooks\n", false]);
  ({ next, source } = b);

  s.children.at(-1)!.emit("exit", 0);
  b = await log();
  assert.deepEqual([b.text, b.live, b.title], ["", false, "run finished"]);
});

test("profile: a section saves to config.json; a bad one changes nothing", async (t) => {
  const s = await setup(t);
  const send = (b: unknown) =>
    fetch(`${s.base}/api/profile`, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(b) });
  const r = await send({ section: "posting", values: { schedule: ["Wed 18:00", "Sat 10:00"], timezone: "Asia/Kolkata" } });
  assert.equal(r.status, 200);
  const cfg = JSON.parse(readFileSync(join(s.root, "config.json"), "utf8"));
  assert.deepEqual([cfg.publish.schedule, cfg.publish.timezone, cfg.publish.requireApproval], [["Wed 18:00", "Sat 10:00"], "Asia/Kolkata", true]);
  assert.deepEqual(s.store.cfg().publish.schedule, ["Wed 18:00", "Sat 10:00"]);
  const bad = await send({ section: "posting", values: { schedule: ["Wed 6pm"], timezone: "Asia/Kolkata" } });
  assert.equal(bad.status, 400);
  assert.match(((await bad.json()) as { error: string }).error, /slot looks like "Mon 19:00"/);
  assert.deepEqual(s.store.cfg().publish.schedule, ["Wed 18:00", "Sat 10:00"]);
});

test("maskSecret: first and last 4 only; short values are all dots", () => {
  assert.equal(maskSecret("AIzaSyD-example-key-7Qx2"), "AIza••••••••7Qx2");
  assert.equal(maskSecret("12345678"), "••••••••");
  assert.equal(maskSecret("  "), "");
});

test("isLocal: loopback without proxy headers or a foreign origin", () => {
  const req = (headers: Record<string, string>, remoteAddress = "127.0.0.1") => ({ headers, socket: { remoteAddress } });
  assert.equal(isLocal(req({}), 4788), true);
  assert.equal(isLocal(req({ origin: "http://localhost:4788" }), 4788), true);
  assert.equal(isLocal(req({}, "::1"), 4788), true);
  assert.equal(isLocal(req({}, "192.168.1.5"), 4788), false);
  assert.equal(isLocal(req({ "cf-connecting-ip": "1.2.3.4" }), 4788), false);
  assert.equal(isLocal(req({ "x-forwarded-for": "1.2.3.4" }), 4788), false);
  assert.equal(isLocal(req({ origin: "https://shorts.example.com" }), 4788), false);
});

test("secrets: state has masked keys only; Show gives the full key on this computer, never through the tunnel", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-secret-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(new URL("../config.json", import.meta.url), join(root, "config.json"));
  const store = createStore(root);
  const KEY = "AIzaSyFAKE-fixture-key-9Zz1";
  const server = createDashboard({ store, root, env: { YT_API_KEY: KEY, TELEGRAM_CHAT_ID: "123", DASHBOARD_ORIGIN: "https://shorts.example.com" } });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const stateText = await (await fetch(`${base}/api/state`)).text();
  assert.ok(!stateText.includes(KEY), "the full key is never in the state");
  const state = JSON.parse(stateText) as { secrets: { keys: { name: string; set: boolean; masked: string }[]; loginAt: string | null } };
  assert.deepEqual(state.secrets.keys.find((k) => k.name === "YT_API_KEY"), { name: "YT_API_KEY", set: true, masked: "AIza••••••••9Zz1" });
  assert.deepEqual(state.secrets.keys.find((k) => k.name === "GOOGLE_TTS_API_KEY"), { name: "GOOGLE_TTS_API_KEY", set: false, masked: "" });
  assert.equal(state.secrets.loginAt, null);

  const show = (name: string, headers: Record<string, string> = {}) => fetch(`${base}/api/secret?name=${name}`, { method: "POST", headers: { "x-shorts-dashboard": "1", ...headers } });
  const ok = await show("YT_API_KEY");
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { name: "YT_API_KEY", value: KEY });
  assert.equal(ok.headers.get("cache-control"), "no-store");
  // Through the tunnel: the configured https origin may press buttons, but never see keys.
  const tunnel = await show("YT_API_KEY", { origin: "https://shorts.example.com", "cf-connecting-ip": "203.0.113.9" });
  assert.equal(tunnel.status, 403);
  assert.equal(((await tunnel.json()) as { error: string }).error, "Open the dashboard on this computer to see keys");
  assert.equal((await show("PATH")).status, 400);
  assert.equal((await show("GOOGLE_TTS_API_KEY")).status, 404);
  assert.equal((await fetch(`${base}/api/secret?name=YT_API_KEY`, { method: "POST" })).status, 403); // no dashboard header
  assert.equal((await fetch(`${base}/api/secret?name=YT_API_KEY`)).status, 404); // GET isn't a route
});

test("commands: login and telegram-id run as dashboard jobs", async (t) => {
  const s = await setup(t);
  const r = await fetch(`${s.base}/api/cmd?c=telegram-id`, { method: "POST", headers: { "x-shorts-dashboard": "1" } });
  assert.equal(r.status, 202);
  assert.equal(s.spawned.at(-1), "telegram-id");
  s.children.at(-1)!.emit("exit", 0);
  assert.equal((await fetch(`${s.base}/api/cmd?c=login`, { method: "POST", headers: { "x-shorts-dashboard": "1" } })).status, 202);
  assert.equal((await fetch(`${s.base}/api/cmd?c=cleanup`, { method: "POST", headers: { "x-shorts-dashboard": "1" } })).status, 400);
});

test("POST /api/reject: rejects a waiting video with a reason; refuses approved, bad ids and other sites", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-reject-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(new URL("../config.json", import.meta.url), join(root, "config.json"));
  const store = createStore(root);
  const r = store.runState("2026-12-04");
  Object.assign(r, { episode: "e04", approval: { episode: "e04", version: 1, status: "asked", channel: "local", history: [] } });
  r.save();
  const r2 = store.runState("2026-12-04-2");
  Object.assign(r2, { episode: "e05", approval: { episode: "e05", version: 1, status: "approved", channel: "local", history: [] } });
  r2.save();
  const server = createDashboard({ store, root, env: {} });
  await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const reject = (ep: string, body: unknown = {}, headers: Record<string, string> = { "x-shorts-dashboard": "1" }) =>
    fetch(`${base}/api/reject?ep=${ep}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

  assert.equal((await reject("e04", {}, {})).status, 403);
  assert.equal((await reject("x1")).status, 400);
  const ok = await reject("e04", { reason: "too fast" });
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as { message: string }).message, "Rejected e04 v1: it won't be published.");
  const a = store.runState("2026-12-04").approval as { status: string; by: string; history: { status: string; note?: string }[] };
  assert.equal(a.status, "rejected");
  assert.equal(a.by, "dashboard");
  assert.deepEqual(a.history.at(-1)?.note, "too fast");
  assert.equal(((await (await reject("e04")).json()) as { message: string }).message, "e04 v1 was already rejected");
  const approved = await reject("e05");
  assert.equal(approved.status, 400);
  assert.equal(((await approved.json()) as { error: string }).error, "e05 v1 is already approved");
});

test("frontend origins: the local React dashboard by default; DASHBOARD_ORIGINS replaces it; no plain-http remote origins", () => {
  assert.deepEqual(frontendOrigins({}), ["http://127.0.0.1:4789", "http://localhost:4789"]);
  assert.deepEqual(frontendOrigins({ DASHBOARD_ORIGINS: "https://dash.example.com/, http://evil.example, http://127.0.0.1:5173" }), ["https://dash.example.com", "http://127.0.0.1:5173"]);
  assert.deepEqual(corsHeaders("http://127.0.0.1:4789", frontendOrigins({}))["access-control-allow-origin"], "http://127.0.0.1:4789");
  assert.deepEqual(corsHeaders("https://evil.example", frontendOrigins({})), {});
  assert.deepEqual(corsHeaders(undefined, frontendOrigins({})), {});
  // Keys: the local frontend (through its proxy) counts as this computer; an https frontend never does.
  const req = (origin: string) => ({ headers: { origin }, socket: { remoteAddress: "127.0.0.1" } });
  assert.equal(isLocal(req("http://127.0.0.1:4789"), 4788, frontendOrigins({})), true);
  assert.equal(isLocal(req("https://dash.example.com"), 4788, ["https://dash.example.com"]), false);
});

test("API from the React frontend: writes through its proxy, CORS preflight, other sites refused", async (t) => {
  const s = await setup(t);
  const port = new URL(s.base).port;
  const fromFrontend = await fetch(`${s.base}/api/ideas`, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json", origin: "http://127.0.0.1:4789" }, body: JSON.stringify({ date: "2026-12-10", text: "Why GPUs love matrices" }) });
  assert.equal(fromFrontend.status, 200);
  assert.equal(fromFrontend.headers.get("access-control-allow-origin"), "http://127.0.0.1:4789");
  const pre = await fetch(`${s.base}/api/settings`, { method: "OPTIONS", headers: { origin: "http://localhost:4789", "access-control-request-method": "POST" } });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get("access-control-allow-headers") ?? "", /x-shorts-dashboard/);
  const evil = await fetch(`${s.base}/api/settings`, { method: "OPTIONS", headers: { origin: "https://evil.example" } });
  assert.equal(evil.headers.get("access-control-allow-origin"), null);
  const evilPost = await fetch(`${s.base}/api/cmd?c=plan`, { method: "POST", headers: { "x-shorts-dashboard": "1", origin: "https://evil.example" } });
  assert.equal(evilPost.status, 403);
  assert.ok(port);
});

test("S22.7: POST /api/relayout checks the video, then starts `relayout <ep> <layout>`", async (t) => {
  const s = await setup(t);
  const send = (ep: string, b: unknown) =>
    fetch(`${s.base}/api/relayout?ep=${ep}`, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": "application/json" }, body: JSON.stringify(b) });
  const run = s.store.runState("2026-12-04");
  run.render = { mp4: join(s.root, "video", "out", "e05.mp4") };
  run.save();
  assert.equal((await send("x", { layout: "desktop" })).status, 400);
  assert.match(((await (await send("e05", { layout: "square" })).json()) as { error: string }).error, /Pick a layout/);
  assert.match(((await (await send("e05", { layout: "reel" })).json()) as { error: string }).error, /already Reel 9:16/);
  assert.match(((await (await send("e99", { layout: "desktop" })).json()) as { error: string }).error, /No run made e99/);
  const r = await send("e05", { layout: "desktop" });
  assert.equal(r.status, 202);
  assert.match(((await r.json()) as { message: string }).message, /Making e05 in Desktop 16:9/);
  assert.equal(s.spawned.at(-1), "relayout e05 desktop");
  assert.equal((await send("e05", { layout: "desktop" })).status, 409); // its job is still running
});


test("templates (E23): the gallery's data, the saved choice, and a template for one video", async (t) => {
  const s = await setup(t);
  const H = { "x-shorts-dashboard": "1", "content-type": "application/json" };
  const list = (await (await fetch(`${s.base}/api/templates`)).json()) as { categories: { id: string }[]; templates: { id: string }[]; selected: unknown; defaultTemplate: string };
  assert.equal(list.categories.length, 25);
  assert.deepEqual([list.selected, list.defaultTemplate], [{ category: null, template: null }, "classic-explainer"]);
  const save = await fetch(`${s.base}/api/settings`, { method: "POST", headers: H, body: JSON.stringify({ category: "horror", template: "dark-cinematic-narration" }) });
  assert.equal(save.status, 200);
  assert.deepEqual(s.store.cfg().template, { category: "horror", id: "dark-cinematic-narration" });
  assert.equal((await fetch(`${s.base}/api/settings`, { method: "POST", headers: H, body: JSON.stringify({ template: "anime-horror" }) })).status, 400);
  const after = (await (await fetch(`${s.base}/api/templates`)).json()) as { selected: unknown };
  assert.deepEqual(after.selected, { category: "horror", template: "dark-cinematic-narration" });

  const gen = (b: unknown) => fetch(`${s.base}/api/generate`, { method: "POST", headers: H, body: JSON.stringify(b) });
  assert.equal((await gen({ template: "anime-horror" })).status, 400);
  assert.equal((await gen({ template: 5 })).status, 400);
  assert.equal((await gen({ prompt: "DNS", template: "fast-facts-countdown" })).status, 202);
  assert.equal(s.spawned.at(-1), "run --new --topic DNS --template fast-facts-countdown");
  s.children.at(-1)!.emit("exit", 0);
});
