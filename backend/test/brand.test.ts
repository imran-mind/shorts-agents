import assert from "node:assert/strict";
import { test } from "node:test";
import { draftPrompt } from "../src/lib/draftsjob.ts";
import { aboutBrand } from "../src/lib/planjob.ts";
import { newSet, setCreateSchema } from "../src/lib/posts.ts";
import { storyPrompt } from "../src/lib/storyjob.ts";

test("E58 S58.2: the brand is in the prompts", () => {
  const set = newSet(setCreateSchema.parse({ idea: "Chatbots", mode: "week" }), new Date());
  const about = aboutBrand({ topics: ["Maths"], audience: "Class 9", tone: ["Calm"] });
  for (const prompt of [draftPrompt(set, "text", ["x"], "Spanish", ["Calm"], null, about), storyPrompt(set, "Spanish", about)]) {
    assert.match(prompt, /Spanish/);
    assert.match(prompt, /They teach: Maths\. Their students: Class 9\. They sound: Calm\./);
  }
});
