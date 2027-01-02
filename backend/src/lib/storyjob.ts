// E48 S48.4 (#178): the 12 line story for the video, fact checked and safety checked before the user sees it, with one
// picture idea per line. No voice or video yet, so nothing is counted yet.
import { z } from "zod";
import type { IdeaSet } from "../api/types.ts";
import type { ask } from "./llm.ts";
import type { JobWork } from "./appjobs.ts";
import { sourcesBlock } from "./sources.ts";
import { snapshotFor, templateRules } from "./templates.ts";

export const SCENES = 12;
/** E50 (#190): one scene is about 5 seconds; 60 seconds is the default. */
export const VIDEO_LENGTHS = [30, 45, 60, 90, 120] as const;
export const scenesFor = (seconds: number = 60) => Math.round(seconds / 5);
const MAX_REWRITES = 2;

const storySchema = (scenes: number) => z.strictObject({ lines: z.array(z.strictObject({ text: z.string().min(1).max(220), picture: z.string().min(1).max(300) })).length(scenes) });
const checkSchema = z.strictObject({
  flags: z.array(z.strictObject({ line: z.number().int().min(1).max(24), major: z.boolean(), problem: z.string().max(300), fix: z.string().min(1).max(220) })).max(24),
  cautions: z.array(z.string().max(200)).max(5),
  sources: z.array(z.string().max(500)).max(20),
});

export function storyPrompt(set: IdeaSet, language: string, about = ""): string {
  // #190: a template picked for this video shapes how the story is told.
  const style = set.videoTemplate ? `${templateRules(snapshotFor({ video: set.videoTemplate }))}\n` : "";
  return `${style}${about ? `About the teacher. ${about}\n` : ""}Write the story of a short teaching video, about ${set.videoLength ?? 60} seconds, in ${language}: exactly ${scenesFor(set.videoLength)} scenes. Each scene has "text", one short line that is easy to say aloud and holds one thought, and "picture", what to show while it is said (in English, no writing in the picture). The first line makes a student want to hear the rest; the last states the thing to remember. Claim nothing the points and sources do not support.
${set.myAngle ? `The teacher's own angle is the heart of the story; build it around this:\n<angle>\n${set.myAngle}\n</angle>\n` : ""}<idea>\n${set.idea}\n</idea>
<points>\n${set.points.map((p, i) => `${i + 1}. ${p.text}`).join("\n")}\n</points>
${sourcesBlock(set.sources)}`;
}

const checkPrompt = (set: IdeaSet, lines: { text: string }[]) =>
  `Fact-check this teaching video script before it is published. Be strict and use the web. For every line with a factual problem give its number, whether it is major (false, unsupported, misleading, or a wrong number or date), the problem, and "fix": the whole replacement line in the same language. In "cautions" name any risky advice (health, money, legal, safety) the teacher should read before saying yes. In "sources" list the pages you opened.
<script>\n${lines.map((l, i) => `${i + 1}: ${l.text}`).join("\n")}\n</script>
<points>\n${set.points.map((p) => `${p.text} ${p.links.join(" ")}`).join("\n")}\n</points>
${sourcesBlock(set.sources)}`;

export const storyWork =
  (ai: typeof ask, language: string, about = ""): JobWork =>
  async (set, step) => {
    await step(1);
    const { data } = await ai(storyPrompt(set, language, about), storySchema(scenesFor(set.videoLength)), { label: "writing your story" });
    const lines = data.lines as { text: string; picture: string }[];
    await step(2);
    for (let round = 0; ; round++) {
      const check = (await ai(checkPrompt(set, lines), checkSchema, { label: "checking the facts", tools: ["WebSearch", "WebFetch"] })).data;
      const major = check.flags.filter((f) => f.major);
      if (major.length && round >= MAX_REWRITES) throw new Error(`facts still wrong: ${major.map((f) => f.problem).join("; ")}`);
      for (const f of major) lines[f.line - 1] = { ...lines[f.line - 1]!, text: f.fix };
      if (!major.length) {
        await step(3);
        return { story: { lines, cautions: check.cautions, sources: check.sources.filter((u) => u.startsWith("https://")) } };
      }
    }
  };
