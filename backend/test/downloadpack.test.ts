// E34 (issue #46): the manual-upload download pack: limits, text, file names, signed links, the ZIP and the routes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test, type TestContext } from "node:test";
import { createDashboard } from "../src/api/server.ts";
import type { DownloadInfo, DownloadLink, DownloadMetaResult } from "../src/api/types.ts";
import {
  cleanHashtags, cutBytes, fileNameFor, fileSlug, fitMeta, fromDraft, LIMITS, metadataText, metaLanguage, metaProblems, parseEdit, readLink, signLink, tagsLength, utf8Bytes, writeZip,
  type PlatformMeta,
} from "../src/lib/downloadpack.ts";
import type { ask } from "../src/lib/llm.ts";
import { createStore, ROOT } from "../src/lib/store.ts";

const META = { title: "Why your DNS breaks at 2 AM", description: "Your site is up but nobody can reach it.\nThe fix is one record.", hashtags: ["#shorts", "#dns", "#devops", "#webdev"], tags: ["dns", "dns records", "web hosting"] };

test("limits: YouTube title 100 characters, description 5000 bytes (Devanagari is 3 bytes), tags 500; Instagram 2200 and 5 hashtags", () => {
  const ok: PlatformMeta = { youtube: { title: "t", description: "d", tags: ["a b", "c"] }, instagram: { caption: "c", hashtags: ["#a"] } };
  assert.deepEqual(metaProblems(ok), []);
  assert.equal(tagsLength(["a b", "c"]), 7); // "a b" counts its quotes (5) + comma (1) + c (1)
  const hindi = "क".repeat(1700); // 1,700 characters, 5,100 bytes
  assert.equal(utf8Bytes(hindi), 5100);
  const bad = metaProblems({ youtube: { title: "x".repeat(101), description: hindi, tags: ["x".repeat(501)] }, instagram: { caption: "c".repeat(2201), hashtags: ["#1", "#2", "#3", "#4", "#5", "#6"] } });
  assert.equal(bad.length, 5);
  assert.match(bad.join(" "), /5100 bytes/);
  assert.equal(utf8Bytes(cutBytes(hindi, 5000)), 4998); // cut on a character, never mid-letter
  assert.match(metaProblems({ ...ok, youtube: { ...ok.youtube, title: "a <b>" } })[0]!, /< or >/);
});

test("fromDraft: YouTube text with hashtags at the end; an Instagram caption (hook, line, call to action) and ≤ 5 hashtags, never #shorts", () => {
  const m = fromDraft(META, "Your [site] is up. So why is it down?", "english", true);
  assert.equal(m.youtube.title, META.title);
  assert.match(m.youtube.description, /one record\.\n\n#shorts #dns #devops #webdev$/);
  assert.deepEqual(m.youtube.tags, ["dns", "dns records", "web hosting"]);
  assert.match(m.instagram.caption, /^Your \[site\] is up\. So why is it down\?\n\nYour site is up but nobody can reach it\. The fix is one record\.\n\nSave this for later/);
  assert.deepEqual(m.instagram.hashtags, ["#dns", "#devops", "#webdev"]);
  // A 16:9 video is no Short.
  assert.doesNotMatch(fromDraft(META, "h", "english", false).youtube.description, /#shorts/);
  // Hindi: the call to action in Devanagari.
  const hi = fromDraft({ ...META, title: "डीएनएस क्यों टूटता है" }, "आपकी साइट चालू है", metaLanguage("डीएनएस", "english"), true);
  assert.match(hi.instagram.caption, /फ़ॉलो करें।$/);
  assert.equal(metaLanguage("plain words", "hinglish"), "hinglish");
  assert.deepEqual(cleanHashtags(["dns", "#DNS", "##web dev!", ""]), ["#dns", "#webdev"]);
});

test("fitMeta: the AI's answer is kept within every limit", () => {
  const m = fitMeta({ youtube: { title: `<${"t".repeat(150)}>`, description: "d", tags: Array.from({ length: 80 }, (_, i) => `tag number ${i}`) }, instagram: { caption: "c", hashtags: ["#shorts", "#a", "#b", "#c", "#d", "#e", "#f"] } });
  assert.deepEqual(metaProblems(m), []);
  assert.deepEqual(m.instagram.hashtags, ["#a", "#b", "#c", "#d", "#e"]);
});

test("parseEdit: only text and lists of words, cleaned and within the limits", () => {
  const cur = fromDraft(META, "h", "english", true);
  const e = parseEdit({ youtube: { tags: ["#dns", "dns", " ttl , cache "] }, instagram: { hashtags: ["dns", "#cloud"] } }, cur);
  assert.ok("meta" in e);
  if ("meta" in e) {
    assert.deepEqual(e.meta.youtube.tags, ["dns", "ttl cache"]);
    assert.deepEqual(e.meta.instagram.hashtags, ["#dns", "#cloud"]);
    assert.equal(e.meta.youtube.title, META.title);
  }
  assert.ok("error" in parseEdit({ youtube: { title: 5 } }, cur));
  assert.ok("error" in parseEdit({ youtube: { title: "x".repeat(101) } }, cur));
});

test("file names: letters, digits, hyphens, underscores; a Hindi title falls back to video_<date>", () => {
  assert.equal(fileNameFor("video", "Why your DNS breaks (at 2 AM)!", "2026-12-04-2", "reel"), "why-your-dns-breaks-at-2-am_9x16.mp4");
  assert.equal(fileNameFor("cover", "Café crème", "2026-12-04", "desktop"), "cafe-creme_16x9_thumbnail.jpg");
  assert.equal(fileSlug("डीएनएस क्यों टूटता है", "2026-12-04-2"), "video_2026-12-04");
  assert.match(fileNameFor("zip", "x", "2026-12-04", "reel"), /^video_2026-12-04_9x16_upload-pack\.zip$/);
});

test("signed links: only this server's, unexpired, and they name the user they were made for", () => {
  const key = Buffer.alloc(32, 7);
  const t = signLink({ u: "u-amy", r: "2026-12-04", k: "video", p: "youtube", e: 2_000 }, key);
  assert.equal(readLink(t, key, 1_000)?.u, "u-amy");
  assert.equal(readLink(t, key, 3_000), null); // expired
  assert.equal(readLink(t, Buffer.alloc(32, 8), 1_000), null); // another key
  const [body, sig] = t.split(".");
  const forged = Buffer.from(JSON.stringify({ u: "owner", r: "2026-12-04", k: "video", p: "youtube", e: 2_000 })).toString("base64url");
  assert.equal(readLink(`${forged}.${sig}`, key, 1_000), null);
  assert.equal(readLink(`${body}`, key, 1_000), null);
});

test("ZIP: a valid archive (stored entries, UTF-8 names) that unzips with Hindi intact; metadata.txt is UTF-8 with a BOM", async (t) => {
  const d = mkdtempSync(join(tmpdir(), "shorts-zip-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const m = fromDraft({ ...META, title: "डीएनएस क्यों टूटता है" }, "आपकी साइट चालू है", "hindi", true);
  const text = metadataText(m, { title: "डीएनएस", episode: "e05", layout: "reel", seconds: 41, disclosure: { required: true, reasons: ["the narration is an AI voice (kokoro)"] } });
  assert.ok(text.startsWith("﻿AI DISCLOSURE: When uploading to YouTube, select 'Yes' for altered or synthetic content."));
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on("data", (c: Buffer) => chunks.push(c));
  async function* video() {
    yield Buffer.from("frame-1 ");
    yield Buffer.from("frame-2");
  }
  await writeZip(out, [
    { name: "video_9x16.mp4", data: video() },
    { name: "metadata.txt", data: Buffer.from(text, "utf8") },
  ]);
  const zip = join(d, "pack.zip");
  writeFileSync(zip, Buffer.concat(chunks));
  const py = spawnSync("python3", ["-I", "-c", "import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(z.read('video_9x16.mp4').decode());print(z.read('metadata.txt').decode('utf-8-sig'))", zip], { encoding: "utf8" });
  if (py.error) return t.skip("python3 isn't installed");
  assert.equal(py.status, 0, py.stderr);
  assert.match(py.stdout, /^frame-1 frame-2\n/);
  assert.match(py.stdout, /डीएनएस क्यों टूटता है/);
  assert.match(py.stdout, /==================== INSTAGRAM ====================/);
});

// ---------- The routes ----------

async function setup(t: TestContext, opts: { meta?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), "shorts-dl-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, "config.json"), join(root, "config.json"));
  cpSync(join(ROOT, "prompts"), join(root, "prompts"), { recursive: true });
  mkdirSync(join(root, "video", "out"), { recursive: true });
  const mp4 = join(root, "video", "out", "e05-dns.mp4");
  writeFileSync(mp4, Buffer.from("0123456789"));
  writeFileSync(join(root, "video", "out", "e05.jpg"), Buffer.from("jpg"));
  const store = createStore(root);
  const run = store.runState("2026-12-04");
  Object.assign(run, {
    episode: "e05",
    done: ["video", "framecheck", "cover"],
    render: { mp4 },
    video: { duration: 41.2 },
    script: { title: "Why DNS breaks", lines: ["Your site is up. So why is it down?", "It's DNS."] },
    ...(opts.meta === false ? {} : { meta: { ...META, cover: join(root, "video", "out", "e05.jpg") } }),
  });
  run.save();
  const asks: string[] = [];
  const fakeAsk = (async (p: string, schema: { parse(v: unknown): unknown }) => {
    asks.push(p);
    return { data: schema.parse({ youtube: { title: `AI title ${asks.length}`, description: "AI description", tags: ["ai tag"] }, instagram: { caption: "AI caption", hashtags: ["#ai", "#shorts"] } }), usage: { usd: 0.001, ms: 5 } };
  }) as typeof ask;
  const server = createDashboard({ store, root, env: {}, ask: fakeAsk, now: () => new Date("2026-12-04T10:00:00Z") });
  await new Promise<void>((d) => server.listen(0, "127.0.0.1", d));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const H = { "x-shorts-dashboard": "1", "content-type": "application/json" };
  const post = (path: string, body: unknown = {}) => fetch(base + path, { method: "POST", headers: H, body: JSON.stringify(body) });
  return { root, base, store, post, asks };
}

test("download info: the video's size, frame and file names; text from its own metadata (no AI call)", async (t) => {
  const s = await setup(t);
  const info = (await (await fetch(`${s.base}/api/download/info?run=2026-12-04`)).json()) as DownloadInfo;
  assert.deepEqual([info.fileName, info.coverFileName, info.width, info.height, info.sizeBytes, info.seconds], ["why-your-dns-breaks-at-2-am_9x16.mp4", "why-your-dns-breaks-at-2-am_9x16_thumbnail.jpg", 1080, 1920, 10, 41.2]);
  assert.equal(info.source, "draft");
  assert.equal(info.metadata.youtube.title, META.title);
  assert.deepEqual(info.limits, LIMITS);
  assert.equal(s.asks.length, 0);
  assert.equal(info.downloaded, null);
  assert.equal((await fetch(`${s.base}/api/download/info?run=2026-01-01`)).status, 404);
  // A video that isn't made yet has no download.
  const making = s.store.runState("2026-12-05");
  making.done.push("research");
  making.save();
  assert.equal((await fetch(`${s.base}/api/download/info?run=2026-12-05`)).status, 400);
});

test("download info: a video without metadata gets it written once by the AI and saved", async (t) => {
  const s = await setup(t, { meta: false });
  const a = (await (await fetch(`${s.base}/api/download/info?run=2026-12-04`)).json()) as DownloadInfo;
  assert.deepEqual([a.source, a.metadata.youtube.title, a.metadata.instagram.hashtags], ["ai", "AI title 1", ["#ai"]]);
  await fetch(`${s.base}/api/download/info?run=2026-12-04`);
  assert.equal(s.asks.length, 1); // saved: only once
  assert.match(s.asks[0]!, /Your site is up\. So why is it down\?/);
  assert.equal(s.store.runState("2026-12-04").costs.at(-1)?.step, "download");
});

test("download edits and Regenerate: saved to the video; one field rewritten; limits enforced", async (t) => {
  const s = await setup(t);
  const bad = await s.post("/api/download/meta?run=2026-12-04", { youtube: { title: "x".repeat(101) } });
  assert.equal(bad.status, 400);
  const ok = (await (await s.post("/api/download/meta?run=2026-12-04", { youtube: { title: "My own title" } })).json()) as DownloadMetaResult;
  assert.equal(ok.metadata.youtube.title, "My own title");
  const again = (await (await fetch(`${s.base}/api/download/info?run=2026-12-04`)).json()) as DownloadInfo;
  assert.deepEqual([again.metadata.youtube.title, again.source], ["My own title", "edited"]);
  const r = (await (await s.post("/api/download/regenerate?run=2026-12-04&field=caption")).json()) as DownloadMetaResult;
  assert.equal(r.metadata.instagram.caption, "AI caption");
  assert.equal(r.metadata.youtube.title, "My own title"); // only the asked field changed
  assert.equal((await s.post("/api/download/regenerate?run=2026-12-04&field=nope")).status, 400);
  assert.equal(s.store.runState("2026-12-04").costs.at(-1)?.step, "download");
});

test("download links: the video streams with its name (Range too), the ZIP has everything, the card says Downloaded", async (t) => {
  const s = await setup(t);
  const link = (await (await s.post("/api/download/link?run=2026-12-04&kind=video&platform=youtube")).json()) as DownloadLink;
  assert.match(link.url, /^\/api\/download\/file\?t=/);
  const v = await fetch(s.base + link.url);
  assert.equal(v.status, 200);
  assert.match(v.headers.get("content-disposition") ?? "", /attachment; filename="why-your-dns-breaks-at-2-am_9x16\.mp4"/);
  assert.equal(await v.text(), "0123456789");
  const part = await fetch(s.base + link.url, { headers: { range: "bytes=2-4" } });
  assert.deepEqual([part.status, await part.text()], [206, "234"]);
  assert.ok(s.store.runState("2026-12-04").downloads);
  const zipLink = (await (await s.post("/api/download/link?run=2026-12-04&kind=zip")).json()) as DownloadLink;
  const zip = Buffer.from(await (await fetch(s.base + zipLink.url)).arrayBuffer());
  const file = join(s.root, "pack.zip");
  writeFileSync(file, zip);
  const py = spawnSync("python3", ["-I", "-c", "import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(sorted(z.namelist()))", file], { encoding: "utf8" });
  if (!py.error) assert.match(py.stdout, /'metadata\.json', 'metadata\.txt', 'why-your-dns-breaks-at-2-am_9x16\.mp4', 'why-your-dns-breaks-at-2-am_9x16_thumbnail\.jpg'/);
  assert.equal(readFileSync(file).subarray(0, 4).toString("hex"), "504b0304");
  // A made-up or tampered link is refused.
  assert.equal((await fetch(`${s.base}/api/download/file?t=abc.def`)).status, 404);
  assert.equal((await s.post("/api/download/link?run=2026-12-04&kind=sideways")).status, 400);
  assert.equal((await s.post("/api/download/copied?run=2026-12-04&field=title&platform=youtube")).status, 204);
});

test("download links are rate limited per user", async (t) => {
  const s = await setup(t);
  const codes: number[] = [];
  for (let i = 0; i < 31; i++) codes.push((await s.post("/api/download/link?run=2026-12-04&kind=cover")).status);
  assert.equal(codes.at(-2), 200);
  assert.equal(codes.at(-1), 429);
});
