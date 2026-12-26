// The plan for an idea: 3 points to teach. S48.1 adds web search, My brand and an angle per kind.
import { z } from "zod";
import type { ask } from "./llm.ts";
import type { JobWork } from "./appjobs.ts";
import { sourcesBlock } from "./sources.ts";

const planSchema = z.strictObject({ points: z.array(z.string().min(1).max(300)).min(1).max(3) });

export const planWork =
  (ai: typeof ask): JobWork =>
  async (set, step) => {
    await step(2);
    const { data } = await ai(`A teacher wants to post about this idea. Write the 3 main points to teach, one short sentence each, in the language of the idea.\n<idea>\n${set.idea}\n</idea>\n${sourcesBlock(set.sources)}`, planSchema, {
      label: "planning your posts",
    });
    await step(3);
    return { points: data.points };
  };
