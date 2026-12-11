// E36 (issue #50): the LinkedIn workspace's API: the profile from the LinkedIn PDF (S36.1), per user only.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createDashboard } from "../src/api/server.ts";
import { createAuth, memoryAuthStore } from "../src/lib/auth.ts";
import { applyCapture, emptyProfile, isPdf, memoryLinkedIn, type Capture } from "../src/lib/linkedin.ts";
import { createStore, ROOT } from "../src/lib/store.ts";
import { createUsers, memoryDirectory } from "../src/lib/users.ts";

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

async function twoUsers(t: TestContext, ask: (prompt: string, opts: { readFiles?: string[]; label?: string }) => Capture) {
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
  const server = createDashboard({ store: ownerStore, root: r, env, auth, users, ask: fakeAsk, linkedin, now: () => NOW });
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
