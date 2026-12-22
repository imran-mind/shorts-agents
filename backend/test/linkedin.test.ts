// E36 (issue #50): the LinkedIn workspace's API: the profile from the LinkedIn PDF (S36.1), per user only.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createDashboard } from "../src/api/server.ts";
import { createAuth, memoryAuthStore } from "../src/lib/auth.ts";
import { applyCapture, emptyProfile, isPdf, memoryLinkedIn, newIdea, type Capture } from "../src/lib/linkedin.ts";
import { createStore, ROOT } from "../src/lib/store.ts";
import { createUsers, memoryDirectory } from "../src/lib/users.ts";
import { geminiDraw, imagePrompt, readImage, sniffImage, type Draw } from "../src/lib/liImage.ts";

const KEY = "k".repeat(40);
const NOW = new Date("2026-12-11T10:00:00Z");
const CAPTURE: Capture = {
  isProfile: true,
  captured: { name: "Amy", headline: "Staff engineer", role: "Staff Engineer", company: "Acme", years: 9, location: "Pune, India", industry: "Software", highlights: ["Led the move to one VM", "Led the move to one VM", " "], about: "Builds things." },
  expertise: ["System design", "Node.js"],
  pillars: [{ title: "Lessons from the job", note: "Stories" }],
};

test("linkedin: a capture fills the profile once; a newer PDF keeps the user's pillars and voice", () => {
  const p = applyCapture(emptyProfile(NOW), CAPTURE, "pdf", NOW);
  assert.equal(p.step, "review");
  assert.equal(p.source, "pdf");
  assert.deepEqual(p.captured.highlights, ["Led the move to one VM"]);
  assert.deepEqual(p.pillars.map((x) => x.title), ["Lessons from the job"]);
  const mine = { ...p, step: "done" as const, pillars: [{ title: "My pillar", note: "" }], voice: { ...p.voice, tone: "Blunt" } };
  const again = applyCapture(mine, { ...CAPTURE, captured: { ...CAPTURE.captured, role: "Principal" } }, "pdf", NOW);
  assert.deepEqual([again.step, again.captured.role, again.pillars[0]!.title, again.voice.tone], ["done", "Principal", "My pillar", "Blunt"]);
  assert.equal(isPdf(new TextEncoder().encode("%PDF-1.7")), true);
  assert.equal(isPdf(new TextEncoder().encode("<html>")), false);
});

async function twoUsers(t: TestContext, ask: (prompt: string, opts: { readFiles?: string[]; label?: string }) => Capture, draw?: Draw | null) {
  const r = mkdtempSync(join(tmpdir(), "shorts-li-"));
  t.after(() => rmSync(r, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(r, "config.json"));
  cpSync(join(ROOT, "prompts"), join(r, "prompts"), { recursive: true });
  const ownerStore = createStore(r);
  const env = { SECRETS_KEY: KEY };
  const users = createUsers({ root: r, dir: memoryDirectory("owner", "boss@example.com"), ownerId: "owner", ownerStore, env });
  let n = 0;
  const codes = ["111111", "222222"];
  const auth = createAuth({ store: memoryAuthStore(), send: async () => {}, newCode: () => codes[n++ % 2]! });
  const fakeAsk = (async (prompt: string, schema: { parse(v: unknown): unknown }, opts: { readFiles?: string[]; label?: string } = {}) => ({ data: schema.parse(ask(prompt, opts)), usage: { usd: 0.01, ms: 5 } })) as never;
  const linkedin = memoryLinkedIn();
  const server = createDashboard({ store: ownerStore, root: r, env, auth, users, ask: fakeAsk, linkedin, now: () => NOW, ...(draw !== undefined ? { draw: () => draw } : {}) });
  await new Promise<void>((d) => server.listen(0, "127.0.0.1", d));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = (path: string, body: BodyInit, type: string, cookie = "") => fetch(base + path, { method: "POST", headers: { "x-shorts-dashboard": "1", "content-type": type, cookie }, body });
  const post = (path: string, body: unknown, cookie = "") => send(path, JSON.stringify(body), "application/json", cookie);
  const signIn = async (email: string, code: string) => {
    await post("/api/auth/request", { email });
    const v = await post("/api/auth/verify", { email, code });
    return (v.headers.get("set-cookie") ?? "").split(";")[0]!;
  };
  const boss = await signIn("boss@example.com", "111111");
  const amy = await signIn("amy@example.com", "222222");
  const get = (path: string, cookie: string) => fetch(base + path, { headers: { cookie } });
  return { base, boss, amy, get, post, send };
}

test("linkedin API: Claude reads the uploaded PDF (that file only), the PDF is deleted, and only its owner sees the profile", async (t) => {
  let read: string[] = [];
  let existed = false;
  const s = await twoUsers(t, (_p, o) => {
    read = o.readFiles ?? [];
    existed = read.every((f) => existsSync(f));
    return CAPTURE;
  });
  const fresh = await (await s.get("/api/linkedin/profile", s.amy)).json();
  assert.deepEqual([fresh.step, fresh.source, fresh.captured.name], ["profile", null, ""]);

  const pdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");
  const up = await s.send("/api/linkedin/profile/pdf", pdf, "application/pdf", s.amy);
  assert.equal(up.status, 200);
  const p = await up.json();
  assert.deepEqual([p.step, p.source, p.captured.company, p.expertise], ["review", "pdf", "Acme", ["System design", "Node.js"]]);
  assert.equal(read.length, 1);
  assert.match(read[0]!, /linkedin[/\\]incoming[/\\][0-9a-f]{16}\.pdf$/);
  assert.ok(existed, "the PDF is there while Claude reads it");
  assert.equal(existsSync(read[0]!), false, "and deleted after");

  // Another user sees only their own (empty) profile.
  assert.equal((await (await s.get("/api/linkedin/profile", s.boss)).json()).captured.company, "");
  assert.equal((await (await s.get("/api/linkedin/profile", s.amy)).json()).captured.company, "Acme");
});

test("linkedin API: not a PDF, too big, not a profile, or too short a description are refused", async (t) => {
  const s = await twoUsers(t, (p) => (p.includes("menu") ? { ...CAPTURE, isProfile: false } : CAPTURE));
  const html = await s.send("/api/linkedin/profile/pdf", "<html></html>", "application/pdf", s.amy);
  assert.equal(html.status, 400);
  assert.match((await html.json()).error, /isn't a PDF/);
  const wrongType = await s.send("/api/linkedin/profile/pdf", "%PDF-1.7", "text/plain", s.amy);
  assert.equal(wrongType.status, 400);
  const big = await s.send("/api/linkedin/profile/pdf", new Uint8Array(5 * 1024 * 1024 + 10).fill(37), "application/pdf", s.amy);
  assert.equal(big.status, 413);
  assert.equal((await s.post("/api/linkedin/profile/typed", { text: "short" }, s.amy)).status, 400);
  const menu = await s.post("/api/linkedin/profile/typed", { text: "Our menu today: paneer tikka, dal makhani, naan and a lot of other menu items." }, s.amy);
  assert.equal(menu.status, 422);
  const typed = await s.post("/api/linkedin/profile/typed", { text: "I'm a staff engineer at Acme in Pune. I lead the platform team and moved our video pipeline to one VM." }, s.amy);
  assert.equal(typed.status, 200);
  assert.equal((await typed.json()).source, "typed");
});

test("linkedin API: without a store (no MongoDB) the routes are off and the section says so", async (t) => {
  const r = mkdtempSync(join(tmpdir(), "shorts-li-off-"));
  t.after(() => rmSync(r, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(r, "config.json"));
  const server = createDashboard({ store: createStore(r), root: r, env: {} });
  await new Promise<void>((d) => server.listen(0, "127.0.0.1", d));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  assert.equal((await fetch(`${base}/api/linkedin/profile`)).status, 404);
  assert.equal((await (await fetch(`${base}/api/config/public`)).json()).sections.linkedin, false);
});

test("linkedin API: the reviewed profile saves (S36.2), moves setup on to post types, and bad input is refused", async (t) => {
  const s = await twoUsers(t, () => CAPTURE);
  await s.send("/api/linkedin/profile/pdf", "%PDF-1.7 x", "application/pdf", s.amy);
  const p = await (await s.get("/api/linkedin/profile", s.amy)).json();
  const input = { captured: { ...p.captured, role: "Principal Engineer", highlights: ["A", "A", "B"] }, expertise: ["Go", " Go ", "Rust"], pillars: [{ title: "Career advice", note: "" }], voice: { language: "hinglish", tone: "Story-teller", audience: "Founders in India", avoid: "Politics" } };
  const saved = await s.post("/api/linkedin/profile", input, s.amy);
  assert.equal(saved.status, 200);
  const v = await saved.json();
  assert.deepEqual([v.step, v.captured.role, v.captured.highlights, v.expertise, v.voice.language], ["types", "Principal Engineer", ["A", "B"], ["Go", "Rust"], "hinglish"]);
  const noPillar = await s.post("/api/linkedin/profile", { ...input, pillars: [] }, s.amy);
  assert.equal(noPillar.status, 400);
  assert.match((await noPillar.json()).error, /at least one content pillar/);
  assert.equal((await s.post("/api/linkedin/profile", { ...input, voice: { ...input.voice, language: "fr" } }, s.amy)).status, 400);
  assert.equal((await (await s.get("/api/linkedin/profile", s.boss)).json()).captured.role, ""); // only Amy's
});

test("linkedin API: post types and rhythm save (S36.4), finish setup, and need a profile, a type and a day", async (t) => {
  const s = await twoUsers(t, () => CAPTURE);
  const input = { postTypes: ["poll", "text"], rhythm: { days: [4, 0, 2, 2], draftBy: "20:30", askAt: "09:00", remind: "morning", notify: { email: true, telegram: false } } };
  assert.equal((await s.post("/api/linkedin/settings", input, s.amy)).status, 400); // no profile yet
  await s.send("/api/linkedin/profile/pdf", "%PDF-1.7 x", "application/pdf", s.amy);
  const p = await (await s.get("/api/linkedin/profile", s.amy)).json();
  await s.post("/api/linkedin/profile", { captured: p.captured, expertise: p.expertise, pillars: p.pillars, voice: p.voice }, s.amy);
  const saved = await (await s.post("/api/linkedin/settings", input, s.amy)).json();
  assert.deepEqual([saved.step, saved.postTypes, saved.rhythm.days, saved.rhythm.remind], ["done", ["text", "poll"], [0, 2, 4], "morning"]);
  assert.equal((await s.post("/api/linkedin/settings", { ...input, postTypes: [] }, s.amy)).status, 400);
  assert.equal((await s.post("/api/linkedin/settings", { ...input, rhythm: { ...input.rhythm, days: [] } }, s.amy)).status, 400);
  assert.equal((await s.post("/api/linkedin/settings", { ...input, rhythm: { ...input.rhythm, draftBy: "25:00" } }, s.amy)).status, 400);
});

test("linkedin API: calendar ideas (S36.5): add, list by range, edit, move, delete; another user can't touch them", async (t) => {
  const s = await twoUsers(t, () => CAPTURE);
  const add = await s.post("/api/linkedin/posts", { day: "2026-12-14", type: "image", about: "Why we moved our video pipeline to one VM", thoughts: "Memory was the hard part" }, s.amy);
  assert.equal(add.status, 200);
  const idea = await add.json();
  assert.match(idea.id, /^[0-9a-f]{16}$/);
  assert.deepEqual([idea.status, idea.source, idea.versions], ["idea", "calendar", []]);
  await s.post("/api/linkedin/posts", { day: "2026-12-20", type: "auto", about: "Hiring juniors" }, s.amy);
  assert.equal((await s.post("/api/linkedin/posts", { day: "2026-13-01", type: "text", about: "x y z" }, s.amy)).status, 400);
  assert.equal((await s.post("/api/linkedin/posts", { day: "2026-12-14", type: "video", about: "x y z" }, s.amy)).status, 400);
  const week = await (await s.get("/api/linkedin/posts?from=2026-12-14&to=2026-12-15", s.amy)).json();
  assert.deepEqual(week.posts.map((p: { about: string }) => p.about), ["Why we moved our video pipeline to one VM"]);
  const moved = await (await s.post("/api/linkedin/posts/edit", { id: idea.id, day: "2026-12-16", type: "text" }, s.amy)).json();
  assert.deepEqual([moved.day, moved.type, moved.about], ["2026-12-16", "text", "Why we moved our video pipeline to one VM"]);
  // Boss sees none of Amy's posts and can neither edit nor delete them.
  assert.deepEqual((await (await s.get("/api/linkedin/posts", s.boss)).json()).posts, []);
  assert.equal((await s.post("/api/linkedin/posts/edit", { id: idea.id, about: "hijack" }, s.boss)).status, 404);
  assert.equal((await s.post("/api/linkedin/posts/delete", { id: idea.id }, s.boss)).status, 404);
  assert.equal((await s.post("/api/linkedin/posts/delete", { id: idea.id }, s.amy)).status, 200);
  assert.equal((await (await s.get("/api/linkedin/posts", s.amy)).json()).posts.length, 1);
});

const DRAFT = { type: "text", about: "One VM, every job", text: "We moved our whole AI video pipeline to one virtual machine.\n\nNo Kubernetes. One box.\n\nWhat would you have done?", imageBrief: "", slides: [], poll: null };

test("linkedin: due drafts: the posting day after its time the day before, an idea on any day, never twice (S36.6)", async () => {
  const { dueDrafts } = await import("../src/lib/linkedinWriter.ts");
  const p = { ...emptyProfile(NOW), step: "done" as const, rhythm: { ...emptyProfile(NOW).rhythm, days: [0], draftBy: "20:00" } };
  const tz = "Asia/Kolkata";
  // Sunday 13 Dec 2026, 19:59 IST: Monday's draft isn't due yet; at 20:00 it is.
  assert.deepEqual(dueDrafts(p, [], new Date("2026-12-13T14:29:00Z"), tz), []);
  assert.deepEqual(dueDrafts(p, [], new Date("2026-12-13T14:30:00Z"), tz), [{ day: "2026-12-14", idea: null }]);
  // An idea on Tuesday (not a posting day) is drafted the evening before too.
  const idea = { ...(await import("../src/lib/linkedin.ts")).newIdea({ day: "2026-12-15", type: "text", about: "Hiring", thoughts: "" }, NOW) };
  assert.deepEqual(dueDrafts(p, [idea], new Date("2026-12-14T15:00:00Z"), tz).map((d) => [d.day, d.idea?.about]), [["2026-12-14", undefined], ["2026-12-15", "Hiring"]]);
  // Once Monday has a draft, never again; setup not done: nothing.
  const drafted = { ...idea, day: "2026-12-14", status: "review" as const };
  assert.deepEqual(dueDrafts(p, [drafted], new Date("2026-12-13T15:00:00Z"), tz), []);
  assert.deepEqual(dueDrafts({ ...p, step: "types" }, [], new Date("2026-12-13T15:00:00Z"), tz), []);
});

test("linkedin tick: drafts the due day from a pillar (or the idea), once, as v1 by the AI (S36.6)", async () => {
  const { linkedinTick } = await import("../src/lib/linkedinTick.ts");
  const store = memoryLinkedIn();
  const prof = { ...applyCapture(emptyProfile(NOW), CAPTURE, "pdf", NOW), step: "done" as const };
  prof.rhythm = { ...prof.rhythm, days: [0], draftBy: "20:00" };
  await store.saveProfile("amy", prof);
  let prompt = "";
  const writer = { root: ROOT, cfg: () => createStore(ROOT).cfg(), now: () => NOW, ask: (async (p: string, s: { parse(v: unknown): unknown }) => ((prompt = p), { data: s.parse(DRAFT), usage: { usd: 0.002, ms: 1 } })) as never };
  const at = new Date("2026-12-13T15:00:00Z");
  const lines = await linkedinTick(store, [{ id: "amy", tz: "Asia/Kolkata", writer }], at);
  assert.deepEqual(lines, ["linkedin amy: drafted 2026-12-14 (text): One VM, every job"]);
  assert.match(prompt, /pick a fresh, specific topic from this pillar: Lessons from the job/);
  const [post] = await store.posts("amy");
  assert.deepEqual([post!.status, post!.source, post!.versions.length, post!.versions[0]!.by, post!.costUsd], ["review", "pillar", 1, "ai", 0.002]);
  assert.deepEqual(await linkedinTick(store, [{ id: "amy", tz: "Asia/Kolkata", writer }], at), []); // never twice
});

test("linkedin API: Draft it now writes the idea (S36.6) once; setup must be done", async (t) => {
  const s = await twoUsers(t, (p) => (p.includes("You write one LinkedIn post") ? (DRAFT as never) : CAPTURE));
  const idea = await (await s.post("/api/linkedin/posts", { day: "2026-12-14", type: "poll", about: "Monolith or microservices?" }, s.amy)).json();
  assert.equal((await s.post("/api/linkedin/posts/draft", { id: idea.id }, s.amy)).status, 400); // no setup yet
  await s.send("/api/linkedin/profile/pdf", "%PDF-1.7 x", "application/pdf", s.amy);
  const p = await (await s.get("/api/linkedin/profile", s.amy)).json();
  await s.post("/api/linkedin/profile", { captured: p.captured, expertise: p.expertise, pillars: p.pillars, voice: p.voice }, s.amy);
  await s.post("/api/linkedin/settings", { postTypes: ["text", "poll"], rhythm: p.rhythm }, s.amy);
  assert.equal((await s.post("/api/linkedin/posts/draft", { id: idea.id }, s.boss)).status, 404);
  const d = await s.post("/api/linkedin/posts/draft", { id: idea.id }, s.amy);
  assert.equal(d.status, 200);
  const v = await d.json();
  assert.deepEqual([v.status, v.type, v.about, v.versions[0].text.slice(0, 9)], ["review", "poll", "Monolith or microservices?", "We moved "]);
  assert.equal((await s.post("/api/linkedin/posts/draft", { id: idea.id }, s.amy)).status, 409);
});

test("linkedin API: review a draft: edit, refine with thoughts, versions, restore, approve; changes undo the approval (S36.8)", async (t) => {
  const SHORT = { ...DRAFT, text: "Shorter now: one VM ran our whole AI video pipeline for a month. What would you do?" };
  let asked = "";
  const s = await twoUsers(t, (p) => (p.includes("You rewrite one LinkedIn post") ? ((asked = p), SHORT as never) : p.includes("You write one LinkedIn post") ? (DRAFT as never) : CAPTURE));
  await s.send("/api/linkedin/profile/pdf", "%PDF-1.7 x", "application/pdf", s.amy);
  const p = await (await s.get("/api/linkedin/profile", s.amy)).json();
  await s.post("/api/linkedin/profile", { captured: p.captured, expertise: p.expertise, pillars: p.pillars, voice: p.voice }, s.amy);
  await s.post("/api/linkedin/settings", { postTypes: ["text"], rhythm: p.rhythm }, s.amy);
  const idea = await (await s.post("/api/linkedin/posts", { day: "2026-12-14", type: "text", about: "One VM" }, s.amy)).json();
  assert.equal((await s.post("/api/linkedin/posts/approve", { id: idea.id }, s.amy)).status, 409); // not drafted
  await s.post("/api/linkedin/posts/draft", { id: idea.id }, s.amy);
  // The user's own edit is v2.
  assert.equal((await s.post("/api/linkedin/posts/text", { id: idea.id, text: "" }, s.amy)).status, 400);
  assert.equal((await s.post("/api/linkedin/posts/text", { id: idea.id, text: "Mine" }, s.boss)).status, 404);
  const e = await (await s.post("/api/linkedin/posts/text", { id: idea.id, text: "  My own words about one VM.  " }, s.amy)).json();
  assert.deepEqual([e.current, e.versions[1].by, e.versions[1].text], [1, "edit", "My own words about one VM."]);
  // Approve, then refine with thoughts: v3, back to review.
  const a = await (await s.post("/api/linkedin/posts/approve", { id: idea.id }, s.amy)).json();
  assert.deepEqual([a.status, a.approvedAt], ["approved", NOW.toISOString()]);
  const r = await s.post("/api/linkedin/posts/refine", { id: idea.id, thoughts: "Make it shorter" }, s.amy);
  assert.equal(r.status, 200);
  const rv = await r.json();
  assert.deepEqual([rv.status, rv.approvedAt, rv.current, rv.versions[2].by, rv.versions[2].note], ["review", null, 2, "thoughts", "Make it shorter"]);
  assert.match(asked, /My own words about one VM\./); // it rewrites the current version
  assert.match(asked, /Make it shorter/);
  // Restore v1.
  assert.equal((await s.post("/api/linkedin/posts/restore", { id: idea.id, n: 9 }, s.amy)).status, 404);
  const back = await (await s.post("/api/linkedin/posts/restore", { id: idea.id, n: 1 }, s.amy)).json();
  assert.deepEqual([back.current, back.versions.length], [0, 3]);
  // Approve; a new type sends it back to review; a move keeps it approved.
  await s.post("/api/linkedin/posts/approve", { id: idea.id }, s.amy);
  const moved = await (await s.post("/api/linkedin/posts/edit", { id: idea.id, day: "2026-12-16" }, s.amy)).json();
  assert.deepEqual([moved.status, moved.day], ["approved", "2026-12-16"]);
  const retyped = await (await s.post("/api/linkedin/posts/edit", { id: idea.id, type: "poll" }, s.amy)).json();
  assert.equal(retyped.status, "review");
});

test("linkedin: approval emails: one per draft, one reminder at its time, never with email off; links carry only the post id (S36.9)", async () => {
  const { approvalMail, linkedinNotify, reminderAt } = await import("../src/lib/linkedinMail.ts");
  const tz = "Asia/Kolkata";
  const store = memoryLinkedIn();
  const prof = { ...emptyProfile(NOW), step: "done" as const };
  prof.rhythm = { ...prof.rhythm, remind: "evening", notify: { email: true, telegram: false } };
  await store.saveProfile("amy", prof);
  const v = { n: 1, by: "ai" as const, text: "We moved our whole AI video pipeline to one VM.\n\nNo Kubernetes.", note: "", at: NOW.toISOString() };
  const draft = { ...newIdea({ day: "2026-12-14", type: "text", about: "One VM", thoughts: "" }, NOW), status: "review" as const, versions: [v] };
  const other = { ...draft, id: "00000000000000ff", day: "2026-12-16" };
  await store.savePost("amy", draft);
  await store.savePost("amy", other);
  const sent: { to: string; subject: string; text: string }[] = [];
  const mailer = async (m: { to: string; subject: string; text: string }) => void sent.push(m);
  const users = [{ id: "amy", email: "amy@example.com", tz }];
  // 13:00 IST: both drafts emailed once.
  const at1 = new Date("2026-12-13T07:30:00Z");
  assert.equal((await linkedinNotify(store, users, mailer, "https://lets-gosocial.com/", at1)).length, 2);
  const m = sent.find((x) => x.subject.includes("14 December"))!;
  assert.equal(m.subject, "Your LinkedIn post for Monday 14 December is ready for your approval");
  assert.match(m.text, /Text post · One VM/);
  assert.match(m.text, /Review & approve: https:\/\/lets-gosocial\.com\/dashboard\/li-review\?post=[0-9a-f]{16}\n/);
  assert.match(m.text, /Refine with my thoughts: .*&refine=1/);
  assert.match(m.text, /Approve by 09:00 on Monday 14 December/);
  assert.match(m.text, /1 more draft is waiting/);
  assert.match(m.text, /Notification settings: https:\/\/lets-gosocial\.com\/dashboard\/li-rhythm/);
  assert.doesNotMatch(m.text, /session|token/i);
  // Again before 18:00: nothing. At 18:00 IST: one reminder each, then never again.
  assert.equal((await linkedinNotify(store, users, mailer, "https://x", new Date("2026-12-13T12:29:00Z"))).length, 0);
  assert.deepEqual(reminderAt(prof, at1.toISOString(), tz), new Date("2026-12-13T12:30:00Z"));
  assert.equal((await linkedinNotify(store, users, mailer, "https://x", new Date("2026-12-13T12:30:00Z"))).length, 2);
  assert.match(sent.at(-1)!.subject, /^Reminder: /);
  assert.equal((await linkedinNotify(store, users, mailer, "https://x", new Date("2026-12-14T12:30:00Z"))).length, 0);
  // Morning reminders: 08:00 the next day; an evening email after 18:00 waits for the next evening.
  assert.deepEqual(reminderAt({ ...prof, rhythm: { ...prof.rhythm, remind: "morning" } }, at1.toISOString(), tz), new Date("2026-12-14T02:30:00Z"));
  assert.deepEqual(reminderAt(prof, "2026-12-13T14:00:00Z", tz), new Date("2026-12-14T12:30:00Z"));
  assert.equal(reminderAt({ ...prof, rhythm: { ...prof.rhythm, remind: "never" } }, at1.toISOString(), tz), null);
  // Email off: a new draft gets nothing.
  await store.saveProfile("amy", { ...prof, rhythm: { ...prof.rhythm, notify: { email: false, telegram: false } } });
  await store.savePost("amy", { ...draft, id: "00000000000000aa", day: "2026-12-18" });
  assert.equal((await linkedinNotify(store, users, mailer, "https://x", new Date("2026-12-15T12:30:00Z"))).length, 0);
  // A failing mailer is reported and retried next time (not recorded as sent).
  await store.saveProfile("amy", prof);
  const lines = await linkedinNotify(store, users, async () => { throw new Error("SMTP down"); }, "https://x", new Date("2026-12-15T12:30:00Z"));
  assert.deepEqual(lines, ["linkedin amy: the email about 2026-12-18 failed: SMTP down"]);
  assert.equal((await store.post("amy", "00000000000000aa"))!.emailedAt, null);
  assert.equal(approvalMail("a@b.co", draft, [draft], "https://x", true).subject, "Reminder: your LinkedIn post for Monday 14 December is ready for your approval");
});

test("linkedin API: mark as posted needs approval and a real linkedin.com link (S36.10)", async (t) => {
  const { linkedinUrl } = await import("../src/lib/linkedin.ts");
  assert.equal(linkedinUrl("https://www.linkedin.com/posts/amy_one-vm-activity-1"), "https://www.linkedin.com/posts/amy_one-vm-activity-1");
  assert.equal(linkedinUrl(" https://linkedin.com/feed/update/urn:li:activity:1 "), "https://linkedin.com/feed/update/urn:li:activity:1");
  for (const bad of ["http://www.linkedin.com/posts/x", "https://evil-linkedin.com/posts/x", "https://linkedin.com.evil.io/x", "https://www.linkedin.com/", "https://u:p@www.linkedin.com/x", "javascript:alert(1)", "linkedin.com/posts/x"]) assert.equal(linkedinUrl(bad), null, bad);
  const s = await twoUsers(t, (p) => (p.includes("You write one LinkedIn post") ? (DRAFT as never) : CAPTURE));
  await s.send("/api/linkedin/profile/pdf", "%PDF-1.7 x", "application/pdf", s.amy);
  const p = await (await s.get("/api/linkedin/profile", s.amy)).json();
  await s.post("/api/linkedin/profile", { captured: p.captured, expertise: p.expertise, pillars: p.pillars, voice: p.voice }, s.amy);
  await s.post("/api/linkedin/settings", { postTypes: ["text"], rhythm: p.rhythm }, s.amy);
  const idea = await (await s.post("/api/linkedin/posts", { day: "2026-12-14", type: "text", about: "One VM" }, s.amy)).json();
  await s.post("/api/linkedin/posts/draft", { id: idea.id }, s.amy);
  const link = "https://www.linkedin.com/posts/amy_one-vm-activity-1";
  assert.equal((await s.post("/api/linkedin/posts/posted", { id: idea.id, link }, s.amy)).status, 409); // not approved
  await s.post("/api/linkedin/posts/approve", { id: idea.id }, s.amy);
  assert.equal((await s.post("/api/linkedin/posts/posted", { id: idea.id, link: "https://example.com/x" }, s.amy)).status, 400);
  assert.equal((await s.post("/api/linkedin/posts/posted", { id: idea.id, link }, s.boss)).status, 404);
  const done = await (await s.post("/api/linkedin/posts/posted", { id: idea.id, link }, s.amy)).json();
  assert.deepEqual([done.status, done.link, done.postedAt], ["posted", link, NOW.toISOString()]);
  // On LinkedIn: no more edits, refines or moves.
  assert.equal((await s.post("/api/linkedin/posts/text", { id: idea.id, text: "x" }, s.amy)).status, 409);
  assert.equal((await s.post("/api/linkedin/posts/edit", { id: idea.id, day: "2026-12-20" }, s.amy)).status, 409);
});

/** The smallest valid PNG (1×1). */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);

test("linkedin images: the Gemini call asks for one square image and reads it back; errors are readable (S36.11)", async () => {
  let sent: { url: string; init: RequestInit } | null = null;
  const ok = (async (url: string, init: RequestInit) => ((sent = { url, init }), new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "here" }, { inlineData: { mimeType: "image/png", data: PNG.toString("base64") } }] } }] })))) as never;
  const d = await geminiDraw("gk", "gemini-3.1-flash-image", ok)("a chart");
  assert.equal(d.mime, "image/png");
  assert.ok(d.data.equals(PNG));
  assert.match(sent!.url, /models\/gemini-3\.1-flash-image:generateContent$/);
  assert.equal((sent!.init.headers as Record<string, string>)["x-goog-api-key"], "gk");
  const body = JSON.parse(String(sent!.init.body));
  assert.deepEqual(body.generationConfig, { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1" } });
  const bad = (async () => new Response(JSON.stringify({ error: { message: "API key not valid" } }), { status: 400 })) as never;
  await assert.rejects(geminiDraw("x", undefined, bad)("p"), /400: API key not valid/);
  const none = (async () => new Response(JSON.stringify({ candidates: [{ finishReason: "IMAGE_SAFETY" }] }))) as never;
  await assert.rejects(geminiDraw("x", undefined, none)("p"), /IMAGE_SAFETY/);
  assert.equal(sniffImage(PNG), "image/png");
  assert.equal(sniffImage(JPEG), "image/jpeg");
  assert.equal(sniffImage(Buffer.from("<svg>")), null);
  assert.match(imagePrompt("A whiteboard with one box", { about: "One VM" }), /One VM[\s\S]*whiteboard[\s\S]*No logos/);
  assert.equal(readImage(tmpdir(), "../../etc/passwd"), null);
});

test("linkedin API: Image + text drafts come with a picture; make a new one, use my own photo, only the owner sees it (S36.11)", async (t) => {
  const IMG = { ...DRAFT, type: "image", imageBrief: "A whiteboard with one box labelled VM" };
  const prompts: string[] = [];
  let failNext = false;
  const draw: Draw = async (p) => {
    prompts.push(p);
    if (failNext) throw new Error("The image AI said 429: quota");
    return { data: PNG, mime: "image/png", usd: 0.039 };
  };
  const s = await twoUsers(t, (p) => (p.includes("You rewrite one LinkedIn post") ? ({ ...IMG, text: "Shorter now: one VM ran our whole AI video pipeline for a month. What would you do?" } as never) : p.includes("You write one LinkedIn post") ? (IMG as never) : CAPTURE), draw);
  await s.send("/api/linkedin/profile/pdf", "%PDF-1.7 x", "application/pdf", s.amy);
  const p = await (await s.get("/api/linkedin/profile", s.amy)).json();
  await s.post("/api/linkedin/profile", { captured: p.captured, expertise: p.expertise, pillars: p.pillars, voice: p.voice }, s.amy);
  await s.post("/api/linkedin/settings", { postTypes: ["image"], rhythm: p.rhythm }, s.amy);
  const idea = await (await s.post("/api/linkedin/posts", { day: "2026-12-14", type: "image", about: "One VM" }, s.amy)).json();
  const d = await (await s.post("/api/linkedin/posts/draft", { id: idea.id }, s.amy)).json();
  assert.equal(d.versions[0].imageBy, "ai");
  assert.match(d.versions[0].image, new RegExp(`^${idea.id}-v1-`));
  assert.match(prompts[0]!, /whiteboard with one box/);
  assert.ok(d.costUsd >= 0.039);
  const img = await s.get(`/api/linkedin/posts/image?id=${idea.id}&n=1`, s.amy);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get("content-type"), "image/png");
  assert.ok(Buffer.from(await img.arrayBuffer()).equals(PNG));
  assert.equal((await s.get(`/api/linkedin/posts/image?id=${idea.id}&n=1`, s.boss)).status, 404); // another user
  assert.equal((await s.get(`/api/linkedin/posts/image?id=${idea.id}&n=7`, s.amy)).status, 404);
  // A refine with the same brief keeps the picture; a new brief in an edit draws again.
  const r = await (await s.post("/api/linkedin/posts/refine", { id: idea.id, thoughts: "Shorter please" }, s.amy)).json();
  assert.ok(r.versions, JSON.stringify(r));
  assert.deepEqual([r.versions[1].image, prompts.length], [d.versions[0].image, 1]);
  const e = await (await s.post("/api/linkedin/posts/text", { id: idea.id, text: "Mine.", imageBrief: "A cloud with a crossed-out K8s wheel" }, s.amy)).json();
  assert.equal(prompts.length, 2);
  assert.match(e.versions[2].image, /-v3-/);
  // Make a new image: approved goes back to review; a failure keeps the post and says why.
  await s.post("/api/linkedin/posts/approve", { id: idea.id }, s.amy);
  const again = await (await s.post("/api/linkedin/posts/image", { id: idea.id }, s.amy)).json();
  assert.deepEqual([again.status, prompts.length], ["review", 3]);
  failNext = true;
  const f = await s.post("/api/linkedin/posts/image", { id: idea.id }, s.amy);
  assert.equal(f.status, 502);
  assert.match((await f.json()).error, /429/);
  const kept = await (await s.get("/api/linkedin/posts?from=2026-12-14&to=2026-12-14", s.amy)).json();
  assert.equal(kept.posts[0].versions[2].image, again.versions[2].image);
  // Use my own photo.
  assert.equal((await s.send(`/api/linkedin/posts/photo?id=${idea.id}`, "<svg/>", "image/svg+xml", s.amy)).status, 400);
  assert.equal((await s.send(`/api/linkedin/posts/photo?id=${idea.id}`, JPEG, "image/jpeg", s.boss)).status, 404);
  const mine = await (await s.send(`/api/linkedin/posts/photo?id=${idea.id}`, JPEG, "image/jpeg", s.amy)).json();
  assert.equal(mine.versions[2].imageBy, "upload");
  assert.equal(mine.versions[2].imageError, undefined);
  assert.equal((await s.get(`/api/linkedin/posts/image?id=${idea.id}&n=3`, s.amy)).headers.get("content-type"), "image/jpeg");
  // A text post has no picture.
  const txt = await (await s.post("/api/linkedin/posts", { day: "2026-12-15", type: "text", about: "Words" }, s.amy)).json();
  assert.equal((await s.post("/api/linkedin/posts/image", { id: txt.id }, s.amy)).status, 409); // not drafted
});

test("linkedin API: without an image key, Make a new image says so and the draft still comes (S36.11)", async (t) => {
  const IMG = { ...DRAFT, type: "image", imageBrief: "A whiteboard" };
  const s = await twoUsers(t, (p) => (p.includes("You write one LinkedIn post") ? (IMG as never) : CAPTURE), null);
  await s.send("/api/linkedin/profile/pdf", "%PDF-1.7 x", "application/pdf", s.amy);
  const p = await (await s.get("/api/linkedin/profile", s.amy)).json();
  await s.post("/api/linkedin/profile", { captured: p.captured, expertise: p.expertise, pillars: p.pillars, voice: p.voice }, s.amy);
  await s.post("/api/linkedin/settings", { postTypes: ["image"], rhythm: p.rhythm }, s.amy);
  const idea = await (await s.post("/api/linkedin/posts", { day: "2026-12-14", type: "image", about: "One VM" }, s.amy)).json();
  const d = await (await s.post("/api/linkedin/posts/draft", { id: idea.id }, s.amy)).json();
  assert.deepEqual([d.status, d.versions[0].image], ["review", undefined]);
  assert.equal((await s.post("/api/linkedin/posts/image", { id: idea.id }, s.amy)).status, 503);
});

test("linkedin API: Image only and Image + text posts need a picture before approval (issue #143)", async (t) => {
  const ONLY = { ...DRAFT, type: "image-only", text: "One VM, one picture of the rack that runs it all.", imageBrief: "A single server rack" };
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const run = async (draw: Draw | null) => {
    const s = await twoUsers(t, (p) => (p.includes("You write one LinkedIn post") ? (ONLY as never) : CAPTURE), draw);
    await s.send("/api/linkedin/profile/pdf", "%PDF-1.7 x", "application/pdf", s.amy);
    const p = await (await s.get("/api/linkedin/profile", s.amy)).json();
    await s.post("/api/linkedin/profile", { captured: p.captured, expertise: p.expertise, pillars: p.pillars, voice: p.voice }, s.amy);
    await s.post("/api/linkedin/settings", { postTypes: ["image-only"], rhythm: p.rhythm }, s.amy);
    const idea = await (await s.post("/api/linkedin/posts", { day: "2026-12-14", type: "image-only", about: "One VM" }, s.amy)).json();
    await s.post("/api/linkedin/posts/draft", { id: idea.id }, s.amy);
    return { s, id: idea.id };
  };
  // No picture (no image key): the draft is kept, but approval is refused.
  const none = await run(null);
  const blocked = await none.s.post("/api/linkedin/posts/approve", { id: none.id }, none.s.amy);
  assert.equal(blocked.status, 409);
  assert.match((await blocked.json()).error ?? "", /picture/);
  // With a picture drawn for the brief: approval goes through.
  const withPic = await run(async () => ({ data: PNG, mime: "image/png", usd: 0.04 }));
  const d = await (await withPic.s.get(`/api/linkedin/posts?from=2026-12-14&to=2026-12-14`, withPic.s.amy)).json();
  assert.equal(d.posts[0].type, "image-only");
  const ok = await withPic.s.post("/api/linkedin/posts/approve", { id: withPic.id }, withPic.s.amy);
  assert.equal(ok.status, 200);
});

// ---- E44 (issue #150): posts as cards ----

test("linkedin: pages of posts newest day first, the status filter and its counts, the page clamped (issues #146, #147, #149)", async () => {
  const { pageOf } = await import("../src/lib/linkedin.ts");
  const posts = Array.from({ length: 27 }, (_, i) => ({ ...newIdea({ day: `2026-12-${String(i + 1).padStart(2, "0")}`, type: "text", about: `Post ${i + 1}`, thoughts: "" }, NOW), status: i % 3 === 0 ? ("posted" as const) : ("idea" as const) }));
  const one = pageOf(posts, { page: 1, status: "all" });
  assert.deepEqual([one.page, one.pages, one.size, one.total, one.posts.length], [1, 3, 12, 27, 12]);
  assert.deepEqual(one.posts.slice(0, 2).map((p) => p.day), ["2026-12-27", "2026-12-26"]);
  assert.deepEqual([one.counts.all, one.counts.posted, one.counts.idea, one.counts.failed], [27, 9, 18, 0]);
  assert.equal(pageOf(posts, { page: 3, status: "all" }).posts.length, 3);
  assert.equal(pageOf(posts, { page: 9, status: "all" }).page, 3); // past the end: the last page
  assert.equal(pageOf(posts, { page: 0, status: "all" }).page, 1);
  const posted = pageOf(posts, { page: 1, status: "posted" });
  assert.deepEqual([posted.total, posted.pages, posted.posts.every((p) => p.status === "posted")], [9, 1, true]);
  assert.deepEqual([pageOf([], { page: 1, status: "all" }).pages, pageOf([], { page: 1, status: "all" }).total], [1, 0]);
});

test("linkedin: history records each status change; a post stuck drafting reads as failed (issues #147, #148)", async () => {
  const { trackedLinkedIn, settle, DRAFTING_STALE_MS } = await import("../src/lib/linkedin.ts");
  let now = NOW;
  const store = trackedLinkedIn(memoryLinkedIn(), () => now);
  const idea = newIdea({ day: "2026-12-14", type: "text", about: "One VM", thoughts: "" }, NOW);
  await store.savePost("amy", idea);
  await store.savePost("amy", { ...idea, about: "One VM, every job" }); // same status: no new entry
  now = new Date(NOW.getTime() + 1000);
  await store.savePost("amy", { ...idea, status: "drafting", updatedAt: NOW.toISOString() });
  const got = await store.post("amy", idea.id);
  assert.deepEqual(got!.history!.map((h) => h.status), ["idea", "drafting"]);
  now = new Date(NOW.getTime() + DRAFTING_STALE_MS + 1);
  const stale = await store.post("amy", idea.id);
  assert.deepEqual([stale!.status, stale!.error], ["failed", "Drafting stopped before it finished"]);
  assert.equal(settle({ ...idea, status: "review" }, now).status, "review");
  await store.savePost("amy", { ...stale!, status: "review" });
  assert.deepEqual((await store.post("amy", idea.id))!.history!.map((h) => h.status), ["idea", "drafting", "review"]);
  assert.equal((await store.post("amy", idea.id))!.error, null);
});

test("linkedin API: the cards list and one post's details: costs per step, history, failure and Retry (issue #150)", async (t) => {
  let broken = false;
  const s = await twoUsers(t, (p) => {
    if (p.includes("You write one LinkedIn post")) {
      if (broken) throw new Error("The AI is overloaded\nstack line");
      return { ...DRAFT, type: "image", imageBrief: "A server rack" } as never;
    }
    return CAPTURE;
  }, async () => ({ data: PNG, mime: "image/png", usd: 0.039, model: "gemini-3.1-flash-image" }));
  await s.send("/api/linkedin/profile/pdf", "%PDF-1.7 x", "application/pdf", s.amy);
  const p = await (await s.get("/api/linkedin/profile", s.amy)).json();
  await s.post("/api/linkedin/profile", { captured: p.captured, expertise: p.expertise, pillars: p.pillars, voice: p.voice }, s.amy);
  await s.post("/api/linkedin/settings", { postTypes: ["text", "image"], rhythm: p.rhythm }, s.amy);
  const a = await (await s.post("/api/linkedin/posts", { day: "2026-12-14", type: "image", about: "One VM" }, s.amy)).json();
  const b = await (await s.post("/api/linkedin/posts", { day: "2026-12-16", type: "text", about: "Monolith or not" }, s.amy)).json();
  const list = await (await s.get("/api/linkedin/posts/list", s.amy)).json();
  assert.deepEqual([list.total, list.page, list.pages, list.posts.map((x: { id: string }) => x.id)], [2, 1, 1, [b.id, a.id]]);
  assert.equal((await (await s.get("/api/linkedin/posts/list", s.boss)).json()).total, 0); // only their own
  assert.equal((await s.get("/api/linkedin/posts/list?status=nope", s.amy)).status, 400);
  assert.equal((await s.get(`/api/linkedin/posts/one?id=${a.id}`, s.boss)).status, 404);

  const d = await (await s.post("/api/linkedin/posts/draft", { id: a.id }, s.amy)).json();
  assert.deepEqual(d.costs.map((c: { step: string; usd: number }) => [c.step, c.usd]), [["text", 0.01], ["image", 0.039]]);
  assert.equal(d.costs[1].model, "gemini-3.1-flash-image");
  assert.equal(d.costUsd, 0.049);
  const one = await (await s.get(`/api/linkedin/posts/one?id=${a.id}`, s.amy)).json();
  assert.deepEqual(one.history.map((h: { status: string }) => h.status), ["idea", "drafting", "review"]);

  broken = true;
  const f = await s.post("/api/linkedin/posts/draft", { id: b.id }, s.amy);
  assert.equal(f.status, 502);
  const failed = await (await s.get(`/api/linkedin/posts/one?id=${b.id}`, s.amy)).json();
  assert.deepEqual([failed.status, failed.error], ["failed", "The AI couldn't write it this time: The AI is overloaded"]);
  assert.equal((await (await s.get("/api/linkedin/posts/list?status=failed", s.amy)).json()).total, 1);
  assert.equal((await s.post("/api/linkedin/posts/approve", { id: b.id }, s.amy)).status, 409); // not drafted
  broken = false;
  const retried = await (await s.post("/api/linkedin/posts/draft", { id: b.id }, s.amy)).json(); // Retry
  assert.deepEqual([retried.status, retried.error], ["review", null]);
  assert.deepEqual(retried.history.map((h: { status: string }) => h.status), ["idea", "drafting", "failed", "drafting", "review"]);
});

test("linkedin tick: a failed draft is saved as Failed with its reason, and the next tick tries it again (issue #147)", async () => {
  const { linkedinTick } = await import("../src/lib/linkedinTick.ts");
  const store = memoryLinkedIn();
  const prof = { ...applyCapture(emptyProfile(NOW), CAPTURE, "pdf", NOW), step: "done" as const };
  prof.rhythm = { ...prof.rhythm, days: [0], draftBy: "20:00" };
  await store.saveProfile("amy", prof);
  let broken = true;
  const writer = { root: ROOT, cfg: () => createStore(ROOT).cfg(), now: () => NOW, ask: (async (_p: string, s: { parse(v: unknown): unknown }) => { if (broken) throw new Error("429 too many"); return { data: s.parse(DRAFT), usage: { usd: 0.002, ms: 1 } }; }) as never };
  const at = new Date("2026-12-13T15:00:00Z");
  assert.deepEqual(await linkedinTick(store, [{ id: "amy", tz: "Asia/Kolkata", writer }], at), ["linkedin amy: drafting 2026-12-14 failed: 429 too many"]);
  const [failed] = await store.posts("amy");
  assert.deepEqual([failed!.status, failed!.error], ["failed", "The AI couldn't write it this time: 429 too many"]);
  broken = false;
  assert.equal((await linkedinTick(store, [{ id: "amy", tz: "Asia/Kolkata", writer }], at)).length, 1);
  const posts = await store.posts("amy");
  assert.deepEqual([posts.length, posts[0]!.status, posts[0]!.id], [1, "review", failed!.id]);
});
