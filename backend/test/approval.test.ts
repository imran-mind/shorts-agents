import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { approvalCaption, approvalOf, buttons, run, type ApprovalDeps } from "../src/agents/approval.ts";
import { cfg, createStore } from "../src/lib/store.ts";
import type { Telegram, TgEvent } from "../src/lib/telegram.ts";
import { Paused } from "../src/pipeline.ts";
import { approveLocally, processUpdates, recentRuns, textCommand } from "../src/tick.ts";

const NOW = new Date("2026-12-04T10:00:00Z"); // Fri 15:30 IST

function fakeTg(events: TgEvent[] = [], configured = true) {
  const sent: { kind: string; text: string }[] = [];
  const tg = {
    configured: () => configured,
    notify: async (text: string) => (sent.push({ kind: "message", text }), 1),
    sendVideo: async (file: string, caption: string) => (sent.push({ kind: "video", text: `${file}\n${caption}` }), { messageId: 77, asPhoto: false }),
    getUpdates: async () => ({ events: events.splice(0), ignored: 0 }),
    answerCallback: async (_id: string, text?: string) => void sent.push({ kind: "toast", text: text ?? "" }),
    chats: async () => [],
  } satisfies Telegram;
  return { tg, sent };
}

function setup(t: TestContext, opts: { configured?: boolean; requireApproval?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), "shorts-approval-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = createStore(root, () => NOW);
  const config = { ...cfg(), publish: { ...cfg().publish, requireApproval: opts.requireApproval ?? true, notBefore: null, timezone: "Asia/Kolkata", schedule: ["Mon 19:00", "Wed 19:00", "Fri 19:00"] } };
  const mp4 = join(root, "e03.mp4");
  writeFileSync(mp4, "video");
  const state = store.runState("2026-12-04");
  Object.assign(state, {
    episode: "e03",
    style: "neon",
    script: { slug: "s-s", title: "T", lines: ["Your [A P I|API] leaks. Why?", "end"] },
    factcheck: { pass: true, sources: [1, 2], rewrites: [] },
    video: { duration: 61.4, music: null },
    meta: { title: "Your API leaks", description: "Line one.\nLine two.", hashtags: ["#shorts", "#api"], cover: join(root, "c.jpg") },
    render: { mp4 },
  });
  state.save();
  const fake = fakeTg([], opts.configured ?? true);
  const deps: ApprovalDeps = { store: { cfg: () => config }, tg: () => fake.tg, now: () => NOW, edit: async (_s, req) => `applied: ${req}` };
  return { store, state, deps, fake, mp4 };
}

test("the caption has title, hook, fact check, style, length and the next post time", (t) => {
  const s = setup(t);
  const text = approvalCaption(s.state, { version: 1, postAt: "Fri 4 Dec, 19:00" });
  assert.equal(text.split("\n")[0], "e03 v1 · Your API leaks");
  for (const part of ["Hook: Your API leaks. Why?", "Fact check: PASS (2 sources, 0 lines rewritten)", "Style: neon · 61 s · no music", "Post time: Fri 4 Dec, 19:00", "#shorts #api"])
    assert.ok(text.includes(part), part);
  assert.deepEqual(buttons("e03", 2)[0]?.map((b) => b.data), ["approve:e03:2", "edit:e03:2"]);
  assert.deepEqual(buttons("e03", 2)[1]?.map((b) => b.data), ["retry:e03:2", "reject:e03:2"]);
});

test("approval sends the video once and pauses until a decision", async (t) => {
  const s = setup(t);
  await assert.rejects(run(s.state, s.deps), Paused);
  assert.equal(s.fake.sent.length, 1);
  assert.match(s.fake.sent[0]?.text ?? "", /Post time: Fri 4 Dec, 19:00/);
  assert.deepEqual([approvalOf(s.state)?.status, approvalOf(s.state)?.version, approvalOf(s.state)?.messageId], ["asked", 1, 77]);
  await assert.rejects(run(s.state, s.deps), Paused); // still waiting: nothing re-sent
  assert.equal(s.fake.sent.length, 1);
});

test("tick: Approve on Telegram approves; the next approval run passes", async (t) => {
  const s = setup(t);
  await assert.rejects(run(s.state, s.deps), Paused);
  const tg = fakeTg([{ kind: "button", data: "approve:e03:1", callbackId: "c1", chatId: "1" }]);
  assert.deepEqual(await processUpdates(s.store, tg.tg, NOW), ["approved e03 v1"]);
  assert.deepEqual(tg.sent, [{ kind: "toast", text: "Approved ✅ e03 v1" }]);
  const fresh = s.store.runState("2026-12-04");
  assert.equal(approvalOf(fresh)?.by, "telegram");
  await run(fresh, s.deps); // no Paused: done
});

test("tick: Edit asks what to change; the next message becomes the edit; old buttons are refused", async (t) => {
  const s = setup(t);
  await assert.rejects(run(s.state, s.deps), Paused);
  const tg = fakeTg([
    { kind: "button", data: "edit:e03:1", callbackId: "c1", chatId: "1" },
    { kind: "text", text: "  make line 1 show a lock ", messageId: 9, chatId: "1" },
    { kind: "button", data: "approve:e03:0", callbackId: "c2", chatId: "1" },
  ]);
  await processUpdates(s.store, tg.tg, NOW);
  assert.deepEqual(tg.sent.map((m) => m.text), [
    "",
    'What should change in e03? Reply with one message (e.g. "make line 3 show a server icon").',
    'Got it. Making e03 v2: "make line 1 show a lock"',
    "That's an old version (v0); the latest is v1",
  ]);
  const edited = s.store.runState("2026-12-04");
  assert.deepEqual([approvalOf(edited)?.status, approvalOf(edited)?.editRequest], ["edit", "make line 1 show a lock"]);

  // The approval step applies the edit and asks again with v2.
  await assert.rejects(run(edited, s.deps), Paused);
  assert.match(s.fake.sent.at(-1)?.text ?? "", /e03 v2 · Your API leaks\nWhat changed: applied: make line 1 show a lock/);
  assert.deepEqual([approvalOf(edited)?.status, approvalOf(edited)?.version], ["asked", 2]);
});

test("a message with nothing waiting gets a short answer", async (t) => {
  const s = setup(t);
  const tg = fakeTg([{ kind: "text", text: "hello", messageId: 1, chatId: "1" }]);
  await processUpdates(s.store, tg.tg, NOW);
  assert.deepEqual(tg.sent, [{ kind: "message", text: "Nothing is waiting for you right now." }]);
});

test("without Telegram: pauses with a local note; approve <eNN> approves", async (t) => {
  const s = setup(t, { configured: false });
  await assert.rejects(run(s.state, s.deps), Paused);
  assert.match(s.state.log.join("\n"), /Telegram isn't set up; watch .*e03\.mp4 and run `approve e03`/);
  assert.match(approveLocally(s.store, "e03", "cli", NOW), /^Approved e03 v1\./);
  assert.match(approveLocally(s.store, "e03", "cli", NOW), /already approved/);
  assert.throws(() => approveLocally(s.store, "e99", "cli", NOW), /No run made e99/);
});

test("approval off in config: approved by config", async (t) => {
  const s = setup(t, { requireApproval: false });
  await run(s.state, s.deps);
  assert.equal(approvalOf(s.state)?.by, "config");
  assert.equal(s.fake.sent.length, 0);
});

test("recentRuns: the last days' runs, newest first", (t) => {
  const s = setup(t);
  for (const id of ["2026-11-25", "2026-12-01", "2026-12-04-2"]) s.store.runState(id).save();
  assert.deepEqual(recentRuns(s.store, "2026-12-04", 3).map((r) => r.date), ["2026-12-04-2", "2026-12-04", "2026-12-01"]);
});

test("tick: Retry redoes video → approval from the same script and asks again with v2", async (t) => {
  const s = setup(t);
  s.state.done.push("research", "script", "factcheck", "style", "video", "framecheck", "cover");
  s.state.save();
  await assert.rejects(run(s.state, s.deps), Paused);
  const tg = fakeTg([{ kind: "button", data: "retry:e03:1", callbackId: "c1", chatId: "1" }]);
  assert.deepEqual(await processUpdates(s.store, tg.tg, NOW), ["retry e03"]);
  assert.match(tg.sent.at(-1)?.text ?? "", /Making e03 again from the same script\. v2 comes here/);
  const again = s.store.runState("2026-12-04");
  assert.deepEqual(again.done, ["research", "script", "factcheck", "style"]);
  assert.equal(approvalOf(again)?.status, "retry");
  await assert.rejects(run(again, s.deps), Paused); // after video/framecheck/cover re-ran: asks again
  assert.match(s.fake.sent.at(-1)?.text ?? "", /e03 v2 · Your API leaks\nWhat changed: made again from the same script/);
});

test("tick: Reject stops the episode for good; later taps are refused", async (t) => {
  const s = setup(t);
  await assert.rejects(run(s.state, s.deps), Paused);
  const tg = fakeTg([
    { kind: "button", data: "reject:e03:1", callbackId: "c1", chatId: "1" },
    { kind: "button", data: "approve:e03:1", callbackId: "c2", chatId: "1" },
  ]);
  assert.deepEqual(await processUpdates(s.store, tg.tg, NOW), ["rejected e03"]);
  assert.deepEqual(tg.sent.map((m) => m.text), ["Rejected ❌ e03", "Rejected e03. Nothing will be published. Start another with `run --new` (or wait for tomorrow's run).", "e03 v1 is already rejected"]);
  const r = s.store.runState("2026-12-04");
  await assert.rejects(run(r, s.deps), /rejected; it won't be published/);
  assert.equal(s.fake.sent.length, 1); // nothing re-sent
});

test("typed words act like buttons; anything else is an edit", () => {
  for (const w of ["Approve", "approved ✅", "ok", "Yes!", "👍", "✅"]) assert.equal(textCommand(w), "approve", w);
  for (const w of ["Reject", "no", "❌"]) assert.equal(textCommand(w), "reject", w);
  for (const w of ["retry", "Try again", "🔁"]) assert.equal(textCommand(w), "retry", w);
  for (const w of ["make line 3 shorter", "approve but shorter", "yes, but slower music"]) assert.equal(textCommand(w), null, w);
});

test("tick: typing Approve approves the waiting video (no edit)", async (t) => {
  const s = setup(t);
  await assert.rejects(run(s.state, s.deps), Paused);
  const tg = fakeTg([{ kind: "text", text: "Approve", messageId: 5, chatId: "1" }]);
  assert.deepEqual(await processUpdates(s.store, tg.tg, NOW), ["approved e03 v1"]);
  assert.deepEqual(tg.sent, [{ kind: "message", text: "Approved ✅ e03 v1" }]);
  assert.equal(approvalOf(s.store.runState("2026-12-04"))?.status, "approved");
});

test("S22.7: a layout switch re-renders through deps.relayout and asks again with the next version", async (t) => {
  const s = setup(t);
  const asked: string[] = [];
  s.deps.relayout = async (_s, layout) => (asked.push(layout), `switched from 9:16 to Desktop 16:9 (same script, voice and scenes)`);
  s.state.approval = { episode: "e03", version: 1, status: "relayout", layoutTo: "desktop", channel: "local", history: [] };
  await assert.rejects(run(s.state, s.deps), Paused);
  assert.deepEqual(asked, ["desktop"]);
  assert.deepEqual([approvalOf(s.state)?.status, approvalOf(s.state)?.version], ["asked", 2]);
  assert.match(s.fake.sent.at(-1)?.text ?? "", /What changed: switched from 9:16 to Desktop 16:9/);

  // A failed switch puts v2 back in front of me, without the target layout.
  s.deps.relayout = async () => {
    throw new Error("render broke");
  };
  s.state.approval = { ...approvalOf(s.state)!, status: "relayout", layoutTo: "reel" };
  await assert.rejects(run(s.state, s.deps), /layout switch failed \(render broke\)/);
  assert.deepEqual([approvalOf(s.state)?.status, approvalOf(s.state)?.version, approvalOf(s.state)?.layoutTo], ["asked", 2, undefined]);
});
