# Video speed baseline (E41 · S41.1)

Where a video's time goes today, before any E41 speed-up. Every later E41 story compares against this file.

## How it is measured

- `pipeline.ts` times every step (`run.timing`, `run.checkpoints[step].ms`) and, since S41.1, its sub-steps
  (`run.subTimings[step]`): `voice`, `plan`, `sheet` (video), `sheet`, `typecheck`, `render` (framecheck), `still`
  (cover), and every AI call as `llm:<label>` with its model, tokens in/out and cached tokens. An AI call made inside a
  sub-step (the scene plan's call) is shown under it.
- Each step, sub-step and AI call is also a New Relic `StepTimed` event (`docs/observability/events.md`), plus one
  per video with `step` `all` (the total).
- The table: `npm run cli -- timings` (last 20 runs; `--last N`, `--run <id>` for one run, `--json`).
  ★ marks the critical path: today every step waits for the one before it, so every step is on it.

## How to fill this file (owner, on the VM)

1. Make one fresh timed video: `npm run cli -- run --new` (or Create → Make a video).
2. `npm run cli -- timings --run <its id>` → paste below under "Fresh run".
3. `npm run cli -- timings --last 20` → paste below under "Last 20 runs". Runs made before S41.1 have step times but
   no sub-steps; the sub-step rows fill in as new videos are made.

## Last 20 runs

_Not measured yet: this development container has no production run files. To be pasted from the VM (step 3)._

## Fresh run

_Not measured yet (step 2)._

## Expected shape (from the code, to be confirmed by the numbers above)

| Step | Expected | Notes |
|---|---|---|
| research | 2–4 min | YouTube + 2–3 AI calls |
| hooks + strategy + script + factcheck + safety | 4–6 min | 5 AI calls one after another; factcheck (web search) the longest |
| video: voice | 0.5–2 min | Kokoro on CPU, or a voice API |
| video: plan | 1–2 min | one AI call, from the words only (could run beside the voice: S41.2) |
| video: sheet | ≈ 0.5 min | a Remotion still render |
| framecheck: render | 3–5 min | `remotion render`, no `--concurrency`, bundles again each time (S41.2) |
| framecheck: frame check | 1–2 min | one `work()` call on the contact sheet |
| cover | ≈ 0.5 min | one cheap AI call + a still |
| **Total** | **≈ 15–20 min** | target after E41: under 5 min |
