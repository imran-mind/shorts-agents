// S41.6 (E41, issue #94): the MP4 uploads while the cover is made; approval takes it only when it's the same file and version.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { BlobStore } from "../src/lib/blob.ts";
import { takeEarly } from "../src/lib/early.ts";
import { saveToBlob, startEarlyUpload, uploadKey } from "../src/lib/videofiles.ts";
import type { Run } from "../src/lib/store.ts";

function fakeBlob() {
  const puts: string[] = [];
  const blob = {
    bucket: "b",
    put: async (_local: string, key: string) => (puts.push(key), `gs://b/${key}`),
    open: async () => new Response(""),
    download: async () => "",
    remove: async () => {},
  } as unknown as BlobStore;
  return { blob, puts };
}

function runFor(date: string, mp4: string) {
  const notes: string[] = [];
  const run = { date, episode: "e01", render: { mp4 }, note: (m: string) => notes.push(m), addCost: () => {}, save: () => {}, notes } as unknown as Run & { save(): void; notes: string[] };
  return run;
}

test("an early upload is taken only for the same file and version", async () => {
  const dir = mkdtempSync(join(tmpdir(), "early-up-"));
  try {
    const mp4 = join(dir, "e01.mp4");
    writeFileSync(mp4, "video one");
    const { blob, puts } = fakeBlob();
    const run = runFor("2026-12-20-up1", mp4);
    startEarlyUpload(run, mp4, { blob, userId: "owner1", version: 1 });

    const url = await takeEarly<string>(run, "upload", uploadKey(mp4, 1, "owner1", "e01"), "approval");
    assert.equal(url, `gs://b/${puts[0]}`);
    assert.match(puts[0]!, /e01\.mp4$/);
    assert.equal(puts.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a different version or a changed file is not taken (approval uploads again)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "early-up-"));
  try {
    const mp4 = join(dir, "e01.mp4");
    writeFileSync(mp4, "video one");
    const { blob } = fakeBlob();
    const run = runFor("2026-12-20-up2", mp4);
    startEarlyUpload(run, mp4, { blob, userId: "owner1", version: 1 });
    assert.equal(await takeEarly<string>(run, "upload", uploadKey(mp4, 2, "owner1", "e01"), "approval"), undefined);

    startEarlyUpload(run, mp4, { blob, userId: "owner1", version: 1 });
    writeFileSync(mp4, "a re-rendered, longer video");
    assert.equal(await takeEarly<string>(run, "upload", uploadKey(mp4, 1, "owner1", "e01"), "approval"), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("no bucket: nothing starts, nothing is taken", async () => {
  const dir = mkdtempSync(join(tmpdir(), "early-up-"));
  try {
    const mp4 = join(dir, "e01.mp4");
    writeFileSync(mp4, "video");
    const run = runFor("2026-12-20-up3", mp4);
    startEarlyUpload(run, mp4, { blob: null, userId: "owner1", version: 1 });
    assert.equal(await takeEarly<string>(run, "upload", uploadKey(mp4, 1, "owner1", "e01"), "approval"), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("saveToBlob with an MP4 already uploaded does not upload the MP4 again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "early-up-"));
  try {
    const mp4 = join(dir, "e01.mp4");
    writeFileSync(mp4, "video");
    const { blob, puts } = fakeBlob();
    const run = runFor("2026-12-20-up4", mp4);
    const saved = await saveToBlob(run, blob, "owner1", 1, new Date(), "gs://b/pre-uploaded.mp4");
    assert.equal(saved?.mp4, "gs://b/pre-uploaded.mp4");
    assert.equal(puts.filter((k) => k.endsWith("e01.mp4")).length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
