import assert from "node:assert/strict";
import { test } from "node:test";
import type { DownloadInfo, PlatformMetadata } from "@contract";
import { anyOver, copyText, counter, fileLine, parseHashtags, parseTags, recommended, tagsLength, utf8Bytes } from "./download.ts";

const LIMITS: DownloadInfo["limits"] = { youtube: { title: 100, descriptionBytes: 5000, tagsChars: 500 }, instagram: { caption: 2200, hashtags: 5 } };
const M: PlatformMetadata = { youtube: { title: "Why DNS breaks", description: "Line\n\n#dns", tags: ["dns", "dns records"] }, instagram: { caption: "Hook", hashtags: ["#dns", "#devops"] } };

test("copy formats (E34): tags comma-separated for YouTube, hashtags space-separated with #", () => {
  assert.equal(copyText(M, "tags"), "dns, dns records");
  assert.equal(copyText(M, "hashtags"), "#dns #devops");
  assert.equal(copyText(M, "title"), "Why DNS breaks");
  assert.deepEqual(parseTags(" dns , dns records,, "), ["dns", "dns records"]);
  assert.deepEqual(parseHashtags("#dns devops, ##cloud"), ["#dns", "#devops", "#cloud"]);
});

test("counters: characters, bytes for YouTube's description (Devanagari is 3 bytes), tags as YouTube counts them", () => {
  assert.deepEqual(counter(M, "title", LIMITS), { text: "14 / 100 characters", over: false });
  assert.equal(utf8Bytes("क"), 3);
  const hi = { ...M, youtube: { ...M.youtube, description: "क".repeat(1700) } };
  assert.deepEqual(counter(hi, "description", LIMITS), { text: "5,100 / 5,000 bytes", over: true });
  assert.equal(anyOver(hi, LIMITS), true);
  assert.equal(tagsLength(["a b", "c"]), 7);
  assert.equal(counter({ ...M, instagram: { ...M.instagram, hashtags: ["#1", "#2", "#3", "#4", "#5", "#6"] } }, "hashtags", LIMITS).over, true);
});

test("file line and the recommended frame per platform", () => {
  assert.equal(fileLine({ width: 1080, height: 1920, seconds: 41.4, sizeBytes: 12_400_000 }), "1080×1920 · 41 s · 12.4 MB");
  assert.equal(fileLine({ width: 1920, height: 1080, seconds: null, sizeBytes: null }), "1920×1080");
  assert.match(recommended("desktop", "youtube"), /main feed/);
  assert.match(recommended("desktop", "instagram"), /Make it 9:16/);
  assert.match(recommended("reel", "youtube"), /Short/);
});
