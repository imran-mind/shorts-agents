// Hooks agent. S40.1: it no longer studies other creators' outliers, so it adds nothing to the hook bank;
// the script keeps picking from the bank (generic patterns, our own remixes). S40.2: this video's hooks are the
// research brief's angles (no AI call); they stay on the run and never go into the bank.
import type { ContentMap } from "../lib/schemas.ts";
import type { Run } from "../lib/store.ts";
import { normalise, sameTopic } from "../lib/text.ts";
import { briefOf } from "./strategy.ts";

// ---------- Pure helpers (tested directly) ----------

export { normalise };

export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** True when the content map already has this topic (fuzzy, either direction). */
export const hasTopic = (map: ContentMap, topic: string) => map.some((t) => sameTopic(t.topic, topic));

// ---------- The hooks step ----------

export async function run(state: Run): Promise<void> {
  const brief = briefOf(state);
  if (brief?.angles.length) {
    state.hooks = brief.angles.map((a) => ({ hook: a.hook, type: a.title }));
    state.note(`hooks: ${brief.angles.length} from the research brief's angles`);
    return;
  }
  state.hooks ??= []; // an older run's hooks stay as they were
  state.note("hooks: no research brief; the script uses your hook bank");
}
