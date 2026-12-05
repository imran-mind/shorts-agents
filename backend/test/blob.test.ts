import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createDashboard } from "../src/api/server.ts";
import { draftsOf } from "../src/api/drafts.ts";
import { blobAllowed, blobFromEnv, blobKey, parseGs } from "../src/lib/blob.ts";
import { createStore, ROOT } from "../src/lib/store.ts";
import { doneAt, expireRun, expiryDue, mp4Of, saveToBlob, syncVideo } from "../src/lib/videofiles.ts";
import { videoDocOf } from "../src/lib/videos.ts";

/** An in-memory Cloud Storage: the JSON API calls blob.ts makes, plus the metadata server's token. */
function fakeGcs() {
  const objects = new Map<string, { body: Buffer; type: string }>();
  const calls: string[] = [];
  let tokens = 0;
  const f = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    calls.push(`${method} ${url.pathname}`);
    if (url.hostname === "metadata.google.internal") return (tokens++, Response.json({ access_token: "vm-token", expires_in: 3600 }));
    const auth = new Headers(init?.headers).get("authorization");
    if (auth !== "Bearer vm-token") return new Response("no auth", { status: 401 });
    if (url.pathname.startsWith("/upload/")) {
      const key = url.searchParams.get("name")!;
      objects.set(key, { body: Buffer.from(init!.body as Uint8Array), type: new Headers(init?.headers).get("content-type") ?? "" });
      return Response.json({ name: key });
    }
    const key = decodeURIComponent(url.pathname.split("/o/")[1] ?? "");
    const o = objects.get(key);
    if (method === "DELETE") return o ? (objects.delete(key), new Response(null, { status: 204 })) : new Response("", { status: 404 });
    if (!o) return new Response("", { status: 404 });
    const range = new Headers(init?.headers).get("range");
    const m = range && /^bytes=(\d+)-(\d*)$/.exec(range);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : o.body.length - 1;
      return new Response(new Uint8Array(o.body.subarray(start, end + 1)), { status: 206, headers: { "content-type": o.type, "content-length": String(end - start + 1), "content-range": `bytes ${start}-${end}/${o.body.length}` } });
    }
    return new Response(new Uint8Array(o.body), { headers: { "content-type": o.type, "content-length": String(o.body.length) } });
  }) as typeof fetch;
  return { fetch: f, objects, calls, tokens: () => tokens };
}

function tmp(t: TestContext) {
  const d = mkdtempSync(join(tmpdir(), "shorts-blob-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

test("keys and URLs: per user and episode; a user may read only their own objects", () => {
  assert.equal(blobKey("owner", "e09", 2, "e09-ai tokens.mp4"), "users/owner/e09/v2-e09-ai-tokens.mp4");
  assert.throws(() => blobKey("../x", "e09", 1, "a.mp4"), /valid/);
  assert.deepEqual(parseGs("gs://b-1/users/a/e1/v1-x.mp4"), { bucket: "b-1", key: "users/a/e1/v1-x.mp4" });
  assert.equal(parseGs("gs://b-1/users/../x"), null);
  assert.equal(parseGs("/local/file.mp4"), null);
  assert.equal(blobAllowed("gs://b-1/users/u-a/e1/v1-x.mp4", "b-1", "u-a"), true);
  assert.equal(blobAllowed("gs://b-1/users/u-a/e1/v1-x.mp4", "b-1", "u-b"), false);
  assert.equal(blobAllowed("gs://other/users/u-a/e1/v1-x.mp4", "b-1", "u-a"), false);
  assert.equal(blobFromEnv({}), null);
  assert.throws(() => blobFromEnv({ BLOB_BUCKET: "Bad Bucket" }), /valid bucket/);
});

test("blob store: upload, ranged read, download and delete, with the VM's token (fetched once)", async (t) => {
  const d = tmp(t);
  const gcs = fakeGcs();
  const blob = blobFromEnv({ BLOB_BUCKET: "shorts-videos" }, gcs.fetch)!;
  writeFileSync(join(d, "a.mp4"), "0123456789");
  const url = await blob.put(join(d, "a.mp4"), "users/owner/e01/v1-a.mp4");
  assert.equal(url, "gs://shorts-videos/users/owner/e01/v1-a.mp4");
  assert.equal(gcs.objects.get("users/owner/e01/v1-a.mp4")?.type, "video/mp4");
  const part = await blob.open(url, "bytes=2-5");
  assert.equal(part.status, 206);
  assert.equal(await part.text(), "2345");
  await blob.download(url, join(d, "back", "a.mp4"));
  assert.equal(readFileSync(join(d, "back", "a.mp4"), "utf8"), "0123456789");
  await blob.remove(url);
  await blob.remove(url); // already gone: fine
  assert.equal(gcs.objects.size, 0);
  assert.equal(gcs.tokens(), 1);
  await assert.rejects(blob.open("gs://another-bucket/x"), /Not an object/);
});

function runIn(t: TestContext) {
  const root = tmp(t);
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  const out = join(root, "video", "out");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "e07-tokens.mp4"), "video-bytes");
  writeFileSync(join(out, "e07-cover.jpg"), "cover-bytes");
  const store = createStore(root, () => new Date("2026-12-05T10:00:00Z"));
  const run = store.runState("2026-12-05");
  run.episode = "e07";
  run.render = { mp4: join(out, "e07-tokens.mp4") };
  run.meta = { title: "Tokens", cover: join(out, "e07-cover.jpg") };
  run.save();
  return { root, store, run, out };
}

test("saveToBlob: uploads once per version; a new version replaces the old objects; the video entry keeps only URLs", async (t) => {
  const { run } = runIn(t);
  const gcs = fakeGcs();
  const blob = blobFromEnv({ BLOB_BUCKET: "shorts-videos" }, gcs.fetch)!;
  const now = new Date("2026-12-05T10:00:00Z");
  assert.equal(await saveToBlob(run, null, "owner", 1, now), null); // no bucket: nothing to do
  const v1 = await saveToBlob(run, blob, "owner", 1, now);
  assert.deepEqual(v1, { version: 1, mp4: "gs://shorts-videos/users/owner/e07/v1-e07-tokens.mp4", cover: "gs://shorts-videos/users/owner/e07/v1-e07-cover.jpg", at: now.toISOString() });
  const puts = gcs.calls.filter((c) => c.startsWith("POST")).length;
  await saveToBlob(run, blob, "owner", 1, now);
  assert.equal(gcs.calls.filter((c) => c.startsWith("POST")).length, puts); // same version: no upload
  await saveToBlob(run, blob, "owner", 2, now);
  assert.deepEqual([...gcs.objects.keys()].sort(), ["users/owner/e07/v2-e07-cover.jpg", "users/owner/e07/v2-e07-tokens.mp4"]);
  const doc = videoDocOf("owner", run)!;
  assert.equal(doc.paths.mp4, "gs://shorts-videos/users/owner/e07/v2-e07-tokens.mp4");
  assert.equal(doc.paths.cover, "gs://shorts-videos/users/owner/e07/v2-e07-cover.jpg");
  assert.equal(draftsOf([run])[0]!.mp4, doc.paths.mp4); // the dashboard plays it from the bucket
});

test("mp4Of: the working copy while it's here, else downloaded from the bucket", async (t) => {
  const { run } = runIn(t);
  const d = tmp(t);
  const gcs = fakeGcs();
  const blob = blobFromEnv({ BLOB_BUCKET: "shorts-videos" }, gcs.fetch)!;
  await saveToBlob(run, blob, "owner", 1, new Date());
  const local = (run.render as { mp4: string }).mp4;
  assert.equal(await mp4Of(run, blob, d), local);
  rmSync(local);
  const back = await mp4Of(run, blob, d);
  assert.notEqual(back, local);
  assert.equal(readFileSync(back, "utf8"), "video-bytes");
  assert.equal(await mp4Of(run, null, d), local); // no bucket: the local path as before
  const remoteOnly = { ...run, render: {} };
  await assert.rejects(mp4Of(remoteOnly, null, d), /BLOB_BUCKET/);
});

test("done and expiry: rejected 1 day later; approved only 1 day after it's on YouTube; never twice", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const run = (o: Record<string, unknown>) => ({ date: "2026-12-05", done: [], current: null, failed: null, log: [], costUsd: 0, costs: [], episode: "e07", ...o });
  const rejected = run({ approval: { status: "rejected", decidedAt: "2026-12-05T11:00:00Z" } });
  assert.deepEqual(doneAt(rejected), { at: "2026-12-05T11:00:00Z", reason: "rejected" });
  assert.equal(expiryDue(rejected, now), true);
  assert.equal(expiryDue(rejected, new Date("2026-12-06T10:59:00Z")), false); // not a full day yet
  const approvedWaiting = run({ approval: { status: "approved", decidedAt: "2026-12-01T00:00:00Z" } });
  assert.equal(doneAt(approvedWaiting), null); // waiting for its slot / upload-pack: kept
  assert.equal(expiryDue(approvedWaiting, now), false);
  const drafted = run({ approval: { status: "approved" }, draft: { youtubeId: "y", at: "2026-12-05T09:00:00Z" } });
  assert.deepEqual(doneAt(drafted), { at: "2026-12-05T09:00:00Z", reason: "on-youtube" });
  const scheduled = run({ approval: { status: "approved" }, publish: { mode: "upload", uploadedAt: "2026-12-06T00:00:00Z" } });
  assert.equal(expiryDue(scheduled, now), false);
  assert.equal(expiryDue(scheduled, new Date("2026-12-07T00:00:00Z")), true);
  assert.equal(expiryDue(run({ approval: { status: "asked" } }), now), false);
  assert.equal(expiryDue({ ...rejected, expired: { at: "x", reason: "rejected" } }, now), false);
});

test("expireRun: deletes the bucket objects and local files, marks the run, and the save deletes the MongoDB entry", async (t) => {
  const { run } = runIn(t);
  const gcs = fakeGcs();
  const blob = blobFromEnv({ BLOB_BUCKET: "shorts-videos" }, gcs.fetch)!;
  await saveToBlob(run, blob, "owner", 1, new Date());
  run.approval = { status: "rejected", decidedAt: "2026-12-04T09:00:00Z" };
  const local = (run.render as { mp4: string }).mp4;
  assert.equal(await expireRun(run, blob, tmp(t), new Date("2026-12-04T10:00:00Z")), false); // too soon
  assert.equal(await expireRun(run, blob, tmp(t), new Date("2026-12-05T10:00:00Z")), true);
  assert.equal(gcs.objects.size, 0);
  assert.equal(existsSync(local), false);
  assert.deepEqual(run.expired, { at: "2026-12-05T10:00:00.000Z", reason: "rejected" });
  assert.equal(draftsOf([run])[0]!.deleted, "2026-12-05T10:00:00.000Z");
  assert.equal(draftsOf([run])[0]!.cover, null);
  assert.equal(await expireRun(run, blob, tmp(t), new Date("2026-12-08T10:00:00Z")), false); // once

  const sink = { up: [] as string[], removed: [] as string[] };
  const handlers = { upsert: async (d: { episode: string }) => void sink.up.push(d.episode), remove: async (ep: string) => void sink.removed.push(ep) };
  await syncVideo(run, videoDocOf("owner", run), handlers);
  assert.deepEqual(sink, { up: [], removed: ["e07"] }); // never re-created
  delete run.expired;
  await syncVideo(run, videoDocOf("owner", run), handlers);
  assert.deepEqual(sink.up, ["e07"]);
});

test("API /media: a gs:// video streams from the bucket with Range, only for its own user", async (t) => {
  const { root, store } = runIn(t);
  const gcs = fakeGcs();
  gcs.objects.set("users/owner/e07/v1-e07-tokens.mp4", { body: Buffer.from("0123456789"), type: "video/mp4" });
  gcs.objects.set("users/u-other/e01/v1-x.mp4", { body: Buffer.from("theirs"), type: "video/mp4" });
  const server = createDashboard({ store, root, env: { BLOB_BUCKET: "shorts-videos" }, fetch: gcs.fetch });
  await new Promise<void>((d) => server.listen(0, "127.0.0.1", d));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/media?p=`;
  const mine = await fetch(base + encodeURIComponent("gs://shorts-videos/users/owner/e07/v1-e07-tokens.mp4"), { headers: { range: "bytes=0-3" } });
  assert.equal(mine.status, 206);
  assert.equal(mine.headers.get("content-range"), "bytes 0-3/10");
  assert.equal(await mine.text(), "0123");
  assert.equal((await fetch(base + encodeURIComponent("gs://shorts-videos/users/owner/e07/v1-e07-tokens.mp4"))).status, 200);
  assert.equal((await fetch(base + encodeURIComponent("gs://shorts-videos/users/u-other/e01/v1-x.mp4"))).status, 404);
  assert.equal((await fetch(base + encodeURIComponent("gs://elsewhere/users/owner/e07/v1-e07-tokens.mp4"))).status, 404);
  assert.equal((await fetch(base + encodeURIComponent("gs://shorts-videos/users/owner/e07/missing.mp4"))).status, 404);
});
