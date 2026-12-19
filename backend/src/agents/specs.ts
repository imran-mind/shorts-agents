// E38 (issue #89), 3D Gadget Showcase: the gadget's specs from reliable pages (the maker's first), each with its
// source. Nothing is invented: a spec without an https source is dropped, and a gadget that can't be found says so
// (the creator then types the specs in the spec review). The next step (specreview) waits for the creator.
import { gadgetOf, cleanSpecs, specsResultSchema } from "../lib/gadget.ts";
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import type { Run } from "../lib/store.ts";

export interface SpecsDeps {
  ask: typeof ask;
}

export async function run(state: Run, deps: SpecsDeps = { ask }): Promise<void> {
  const g = gadgetOf(state);
  if (!g) {
    state.note("specs: not a gadget showcase, nothing to research");
    return;
  }
  const { data, usage } = await deps.ask(
    prompt("specs", { gadget: g.name, focus: g.focus ?? "", focus_line: g.focus ? `, most of all about ${g.focus}` : "" }),
    specsResultSchema,
    { tools: ["WebSearch", "WebFetch"], label: `looking up the specs of ${g.name}` },
  );
  state.addCost(usage.usd, usage.ms, "specs", usage);
  const specs = data.found ? cleanSpecs(data.specs) : [];
  const dropped = data.specs.length - specs.length;
  state.gadget = { ...g, kind: data.kind, product: data.product.trim() || g.name, found: data.found && specs.length > 0, note: data.note, specs };
  state.note(
    data.found && specs.length
      ? `specs: ${specs.length} specs of ${data.product || g.name} with their sources${dropped ? ` (${dropped} without a source left out)` : ""}`
      : `specs: couldn't find reliable specs for "${g.name}"${data.note ? ` (${data.note})` : ""}: enter them yourself in the spec review`,
  );
}
