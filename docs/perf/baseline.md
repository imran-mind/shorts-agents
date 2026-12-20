# Video time baseline (E41, issue #94)

How long one video takes, step by step, before and after the E41 speed work.

## How to measure

On the server (or locally after a few videos):

```bash
npm run cli -- timings --last 20     # median and p90 per step, sub-step and AI call; ● = critical path
```

- **Steps** come from `run.timing` (`pipeline.ts`).
- **Sub-steps** come from `run.subTiming` (`lib/timings.ts` `timed()`): `video.voice`, `video.plan`, `video.sheet`,
  `framecheck.check`, `framecheck.sheet`, `framecheck.render`, `cover.still`.
- **AI calls** come from the run's cost lines (`ms`, `label`, `model`, input `tokens`, `cached`); "Cache hit" is the
  share of input tokens the provider read from its prompt cache.
- Each stage, each AI call and the total per video is also sent to New Relic as `StepTimed`
  (`docs/observability/events.md`): `SELECT median(durationMs) FROM StepTimed FACET step, subStep SINCE 7 days ago`.

Only runs made after S41.1 (2026-12-20) have sub-step, token and cache data; older runs show steps only.

## Baseline (before S41.2)

The build session had no production run files, so the measured table is still to be pasted here from the VM
(`timings --last 20`, owner). Expected from the code (E41 plan, section 1):

| Step | Expected | Notes |
|---|---|---|
| research | 2–4 min | own channel + genre, 2–3 AI calls |
| hooks + strategy + script | 2–3 min | 3 serial AI calls |
| factcheck | 1–2 min | web search; the longest AI call |
| safety | 20–40 s | one cheap AI call |
| video.voice | 0.5–2 min | Kokoro on CPU, or Google / Fish / Sarvam |
| video.plan | 1–2 min | one AI call, needs only the words |
| video.sheet | ≈ 30 s | Remotion still (bundles the project) |
| framecheck.check | 1–2 min | `work()` on the contact sheet |
| framecheck.render | 3–5 min | Remotion render on 4 vCPU, bundled again |
| cover | ≈ 30 s | one AI call + a still (bundled again) |
| **Total** | **≈ 17 min** | every step one after the other |

## After S41.2 (quick wins)

What changed (same resolution, codec, fps and quality settings):

- Remotion: the project is bundled once (`video/out/bundles/<key>`, key = the files under `src/` and `public/`) and
  the sheet, render and cover still reuse it until a file changes; renders use every CPU core (`--concurrency`,
  `REMOTION_CONCURRENCY` overrides).
- Video step: the voice and the scene plan run side by side (the plan needs only the words).
- factcheck ‖ safety run side by side; if the fact check rewrote lines, safety runs once more on the final words.
- Prompt caching: OpenAI and Gemini cache a repeated prompt prefix on their own, and the Claude CLI caches its system
  prompt; the cache hits are now measured per call. Explicit `cache_control` needs a direct Claude API path (not
  the CLI), so it waits for a later story.

Measured in the build session (a 6 s test episode, 4 vCPU, no AI calls; old = `REMOTION_WARM_BUNDLE=0` and
Remotion's default of half the cores):

| Part | Before | After |
|---|---|---|
| contact sheet (first bundle) | 16 s | 5 s |
| render | 15 s | 11 s |
| cover still | 3 s | 1 s |
| output | H.264 1080×1920, 30 fps, 188 frames, AAC | the same |

Expected saving on a real 55 s video: 2–5 min per video (render and sheet bundling 1–3 min, voice ‖ plan 1–2 min, factcheck ‖ safety
20–40 s). Paste the measured "after" table here from `timings --last 10` once 10 videos are made on the VM.
