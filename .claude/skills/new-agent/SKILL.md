---
name: new-agent
description: Add a new pipeline step ("agent") to the Shorts Agent backend — Zod schema, prompt file, agent module, tests for its non-LLM logic, wiring into the pipeline and the dashboard graph, then a real try with `step <name>`. Use when a story adds or replaces a step such as research, script, factcheck or cover.
---

# Add a pipeline agent

All paths are under `backend/` unless noted. Read `backend/CLAUDE.md` (agent contract, architecture rules, domain rules) first.

1. **Schema** — in `src/lib/schemas.ts` add `export const <name>Schema = z.object({...})` and its `type`. Every Claude
   output is validated: it's sent as JSON schema and re-checked with `schema.parse()`. No free-text parsing.
2. **Prompt** — `prompts/<name>.md` with `{{variable}}` placeholders, loaded by `src/lib/prompts.ts`. Include the channel
   profile (`channel`, `niche`, `audience`, `description`) when it writes content, and the lessons when it shapes a script.
3. **Agent** — `src/agents/<name>.ts` exporting `run(state: Run): Promise<void>`:
   read inputs from the run + collections (`src/lib/store.ts` only) → `ask()` (or `work()` with an explicit
   `allowedTools` list) from `src/lib/llm.ts` → post-process in code (maths never goes to the LLM) → write outputs to the
   run and collections → `state.note("<name>: one-line summary")`. It must be idempotent: running it twice never
   duplicates uploads or collection entries.
4. **Test** — `test/<name>.test.ts` with `node:test` for the logic (LLM mocked through the deps the agent takes).
5. **Wire** — add the step to the pipeline order in `src/cli.ts` (and `src/pipeline.ts` if it needs special handling).
   Add its output fields to `RunView` in `src/api/types.ts` (the contract) so the dashboard can show them.
6. **Dashboard** — add a node to `NODES`/`EDGES` in `frontend/src/lib/graph.ts` (and its status/summary in `statusOf`),
   and a `case` in `frontend/src/pages/runs/StepPanel.tsx` showing what it produced (text as text; links via `safeUrl`).
7. **Try it** — `npx tsx src/cli.ts step <name>` on today's run, then the `checks` skill.

Missing optional keys must never crash the run: skip with a log line or fall back to a manual path.
