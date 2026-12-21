// Instagram caption and hashtags (#127): the limits, Hindi text kept whole, the hashtags never cut.
import { test } from "node:test";
import assert from "node:assert/strict";
import { instagramCaption, LIMITS, fromDraft } from "../src/lib/downloadpack.ts";

test("the caption is the text then the hashtags, within 2,200 characters", () => {
  const out = instagramCaption({ caption: "Hook line\n\nBody.", hashtags: ["#ai", "#tech"] });
  assert.equal(out, "Hook line\n\nBody.\n\n#ai #tech");
});

test("a long caption gives way so the hashtags stay whole", () => {
  const hashtags = ["#one", "#two", "#three", "#four", "#five"];
  const out = instagramCaption({ caption: "x".repeat(5000), hashtags });
  assert.ok(out.length <= LIMITS.instagram.caption);
  assert.ok(out.endsWith("#one #two #three #four #five"));
});

test("Hindi captions keep their characters (no broken code points)", () => {
  const hindi = "यह एक छोटा वीडियो है। ".repeat(300);
  const out = instagramCaption({ caption: hindi, hashtags: ["#हिंदी"] });
  assert.ok(out.length <= LIMITS.instagram.caption);
  assert.ok(!/�/.test(out));
  assert.ok(out.endsWith("#हिंदी"));
});

test("a draft's Instagram text has at most 5 hashtags and never #shorts", () => {
  const m = fromDraft({ title: "T", description: "D", hashtags: ["#shorts", "#a", "#b", "#c", "#d", "#e", "#f"], tags: [] }, "Hook", "english", true);
  assert.ok(m.instagram.hashtags.length <= LIMITS.instagram.hashtags);
  assert.ok(!m.instagram.hashtags.some((h) => /^#shorts?$/i.test(h)));
});
