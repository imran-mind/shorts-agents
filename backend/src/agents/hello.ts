// Phase 1 connection test: one schema-checked Claude call, saved in the run file.
import { ask } from "../lib/llm.ts";
import { prompt } from "../lib/prompts.ts";
import { helloSchema } from "../lib/schemas.ts";
import type { Run } from "../lib/store.ts";

/** Tests pass a fake `ask`. */
export async function run(state: Run, deps: { ask: typeof ask } = { ask }): Promise<void> {
  const { data, usage } = await deps.ask(prompt("hello"), helloSchema);
  state.hello = data;
  state.addCost(usage.usd, usage.ms, "hello", usage.provider);
  state.note(`hello: "${data.greeting}" ($${usage.usd.toFixed(4)})`);
}
