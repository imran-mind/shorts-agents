// E48 S48.1 (#175): the plan for an idea: 3 main points with where they came from, and a different teaching angle for
// each kind of post. With no source Claude searches the web; a link is kept only if it opens.
import { z } from "zod";
import type { AppSettings, IdeaSet, PlanPoint, PostKind } from "../api/types.ts";
import type { ask } from "./llm.ts";
import type { JobWork } from "./appjobs.ts";
import { linkOpens, sourcesBlock, type GetPage } from "./sources.ts";

export const ANGLES: Record<PostKind, string> = {
  video: "The full answer",
  carousel: "Five steps, one on each page",
  text: "One common mistake",
  image: "One habit to try today",
  short: "One surprising line",
  pdf: "A checklist to save",
};

const line = z.string().min(1).max(200);
const planSchema = z.strictObject({
  points: z.array(z.strictObject({ text: z.string().min(1).max(300), links: z.array(z.string().max(500)).max(4), own: z.boolean() })).min(1).max(3),
  angles: z.strictObject({ video: line, carousel: line, text: line, image: line, short: line, pdf: line }),
});

/** E58 S58.2: what every prompt is told about the writer. */
export const aboutBrand = (brand: Pick<AppSettings, "topics" | "audience" | "tone">): string =>
  [brand.topics.length && `They teach: ${brand.topics.join(", ")}.`, brand.audience && `Their students: ${brand.audience}.`, brand.tone.length && `They sound: ${brand.tone.join(", ")}.`].filter(Boolean).join(" ");

export function planPrompt(set: IdeaSet, brand: AppSettings): string {
  const about = aboutBrand(brand);
  const from = set.sources.length
    ? `Use only the idea and the sources. A point taken from a source lists that source's link in "links".\n${sourcesBlock(set.sources)}`
    : `Search the web. Every point that states a fact lists in "links" the https pages you actually opened for it. Never make up a link.`;
  return `A teacher wants to post about the idea below. ${about}
Write the 3 main points to teach, one short sentence each, in the language of the idea. Set "own" to true for a point that is only the teacher's own words or opinion.
Then write one teaching angle for each kind of post, so that the posts teach different things: ${Object.entries(ANGLES).map(([k, v]) => `${k}: "${v}"`).join(", ")}. Make each angle specific to this idea, in the same language.
<idea>\n${set.idea}\n</idea>
${from}`;
}

/** Only links we can stand behind; a point with none is the teacher's own words, or is left out. */
export async function sourcedPoints(set: IdeaSet, points: PlanPoint[], get?: GetPage): Promise<PlanPoint[]> {
  const given = new Set(set.sources.flatMap((s) => (s.url ? [s.url] : [])));
  const out: PlanPoint[] = [];
  for (const p of points) {
    const links: string[] = [];
    for (const url of new Set(p.links)) if (set.sources.length ? given.has(url) : await linkOpens(url, get)) links.push(url);
    // With the user's own sources (a file has no link) the point stays; a web point without a page does not.
    if (links.length || p.own || set.sources.length) out.push({ text: p.text, links, own: p.own });
  }
  return out;
}

export const planWork =
  (ai: typeof ask, brand: AppSettings, get?: GetPage): JobWork =>
  async (set, step) => {
    await step(1);
    const { data } = await ai(planPrompt(set, brand), planSchema, {
      label: "planning your posts",
      ...(set.sources.length ? {} : { tools: ["WebSearch", "WebFetch"] }),
    });
    await step(2);
    const points = await sourcedPoints(set, data.points, get);
    if (!points.length) throw new Error("no point has a source");
    await step(3);
    return { points, angles: data.angles };
  };
