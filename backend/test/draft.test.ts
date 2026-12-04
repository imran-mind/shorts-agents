import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { uploadDraft } from "../src/agents/draft.ts";
import { insertBody } from "../src/lib/youtube.ts";
import { createStore, ROOT } from "../src/lib/store.ts";

test("insertBody: a draft has no publishAt; a scheduled upload keeps it", () => {
  const v = { file: "x", title: "t", description: "d", tags: [], madeForKids: false, syntheticMedia: true };
  assert.deepEqual(insertBody({ ...v, publishAt: null }).status, { privacyStatus: "private", selfDeclaredMadeForKids: false, containsSyntheticMedia: true });
  assert.equal(insertBody({ ...v, publishAt: new Date("2026-12-07T13:30:00Z") }).status.publishAt, "2026-12-07T13:30:00.000Z");
});

test("uploadDraft: approved only, uploads once with no publish time, sets the thumbnail", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "shorts-draft-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  const store = createStore(root);
  const run = store.runState("2026-12-04-2");
  Object.assign(run, {
    episode: "e02",
    meta: { title: "RAG", description: "d", hashtags: ["#shorts"], tags: ["rag"], pinnedComment: "", cover: "/c.jpg" },
    render: { mp4: "/v.mp4" },
    approval: { episode: "e02", version: 1, status: "asked", channel: "local", history: [] },
  });
  run.save();
  const calls: unknown[] = [];
  const uploader = {
    upload: async (v: { publishAt: Date | null }) => (calls.push(["upload", v.publishAt]), "vid12345678"),
    setThumbnail: async (id: string, file: string) => void calls.push(["thumb", id, file]),
  } as never;

  await assert.rejects(uploadDraft(store, "e02", uploader, new Date()), /isn't approved/);
  assert.deepEqual(calls, []);

  const r2 = store.runState("2026-12-04-2");
  (r2.approval as { status: string }).status = "approved";
  r2.save();
  const lines = await uploadDraft(store, "e02", uploader, new Date());
  assert.match(lines[0] ?? "", /private draft: https:\/\/studio\.youtube\.com\/video\/vid12345678\/edit/);
  assert.deepEqual(calls, [["upload", null], ["thumb", "vid12345678", "/c.jpg"]]);
  assert.match((await uploadDraft(store, "e02", uploader, new Date()))[0] ?? "", /already a draft/);
  assert.equal(calls.length, 2); // nothing uploaded twice
});
