import assert from "node:assert/strict";
import { test } from "node:test";
import { pickStyle, run } from "../src/agents/style.ts";
import { snapshotFor } from "../src/lib/templates.ts";
import type { Run } from "../src/lib/store.ts";

const STYLES = [{ name: "box-world" }, { name: "neon" }, { name: "chapters" }];
const post = (style: string, i = 0) => ({ episode: `e${i}`, title: "t", style });

test("no history: the first configured style", () => {
  assert.equal(pickStyle(STYLES, []), "box-world");
});

test("the least used style among the last 3 posts wins", () => {
  assert.equal(pickStyle(STYLES, [post("box-world"), post("neon")]), "chapters");
  assert.equal(pickStyle(STYLES, [post("box-world"), post("chapters")]), "neon");
});

test("only the last styles.length posts count; ties go to config order", () => {
  // Older posts are all neon, but the last 3 use each style once: a tie, so box-world.
  const history = [post("neon", 1), post("neon", 2), post("neon", 3), post("box-world", 4), post("neon", 5), post("chapters", 6)];
  assert.equal(pickStyle(STYLES, history), "box-world");
});

test("posts with an unknown or missing style don't count", () => {
  assert.equal(pickStyle(STYLES, [{ episode: "e1", title: "t" }, post("retro"), post("box-world")]), "neon");
});

/** The style step on a run made from a template, with `look` as the user's saved look. */
async function styled(template: string | null, env: Record<string, string>, look = "anime") {
  const notes: string[] = [];
  const state = { template: snapshotFor({ video: template }), note: (m: string) => notes.push(m) } as unknown as Run;
  await run(state, { store: { cfg: () => ({ styles: STYLES, video: { visualStyle: look } }), posted: { get: () => [] } } as never, env });
  return { style: state.style, look: state.visualStyle, note: notes.join("\n") };
}

test("E43: the AI Faceless Story template draws pictures in the user's look, with a key or in mock mode", async () => {
  assert.deepEqual(await styled("ai-faceless-story", { FAL_KEY: "k" }), { style: "ai_faceless_story", look: "anime", note: "style: AI Faceless Story (anime)" });
  assert.equal((await styled("ai-faceless-story", { MOCK_IMAGE_GEN: "true" })).style, "ai_faceless_story");
});

test("E43: without a fal.ai key the video falls back to a rotating style and says so; other templates are unchanged", async () => {
  const r = await styled("ai-faceless-story", { MOCK_IMAGE_GEN: "false" });
  assert.deepEqual([r.style, r.look], ["box-world", undefined]);
  assert.match(r.note, /needs a fal\.ai key/);
  assert.equal((await styled(null, { FAL_KEY: "k" })).style, "box-world");
  assert.equal((await styled("bold-neon-facts", { FAL_KEY: "k" })).style, "neon");
});
