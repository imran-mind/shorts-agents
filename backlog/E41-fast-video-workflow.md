# E41 · Fast video workflow, same quality, built to go viral (issue #94)

[← Backlog](../backlog.md)

Status: **approved** by the owner (2026-12-20), starting S41.1. Branch when built: `feature/fast-video-workflow`.

## 1. Codebase findings and baseline

- **Order today** (`cli.ts`, after #92): `research → hooks → strategy → script → factcheck → safety → style → video → framecheck → cover → approval`. `pipeline.ts` runs them one at a time; each leaves `run.checkpoints[step]` (`ms`, attempts, cost) and `run.timing`.
- **Inside `video`** (`agents/video.ts`), serial: write the script file → voice (`video/tts/voice.py`, Kokoro on CPU, or Google/Fish/Sarvam over HTTP) → scene plan (`lib/scenePlan.ts` `planScenes`, one LLM call; its input is the words only, **not the voice timing**, so it can run beside the voice) → music pick (code) → contact sheet (`scripts/sheet.mjs`, a Remotion still render).
- **`framecheck`** renders the MP4 (`scripts/render.mjs`: `remotion render <id> --codec=h264`, no `--concurrency`, bundles the project again on every call) and runs `work()` on the contact sheet; a fix renders again.
- **`cover`** is one cheap `ask()` for title/caption/tags plus a still; it does not need the MP4.
- **No prompt caching** anywhere (`lib/llm.ts`, `openai.ts`, `gemini.ts`); the Claude CLI caches only within a session, and we pass `--no-session-persistence`.
- **Server:** one `e2-standard-4` VM (4 vCPU, 16 GB) for the API, jobs and renders; one video at a time per shared server (E17 line).
- **Measured baseline:** this session has no production run files (no `data/runs` here), so the per-step table is **S41.1's first output**: a `npm run cli -- timings --last 20` report from `run.checkpoints` on the VM. Expected shape from the code (to be confirmed): research 2–4 min (YouTube + 2–3 LLM calls), hooks + strategy + script + factcheck + safety ≈ 4–6 min (5 serial LLM calls, factcheck with web search the longest), voice 0.5–2 min, scene plan 1–2 min, contact sheet ≈ 0.5 min, render 3–5 min on 4 vCPU, frame check 1–2 min, cover ≈ 0.5 min.
- **Critical path today:** every step; nothing overlaps.

## 2. Target graph (nodes, inputs → outputs)

```
            ┌─ research (web, E40) ─┐
 trigger ───┤                       ├─ angle+hooks+strategy (1 call) ─ script ─┬─ factcheck ─┐
            └─ taste (cached) ──────┘                                          └─ safety ────┴─ (rewrite if needed)
   ─┬─ voice (parallel chunks) ─────────┐
    ├─ scene plan (from words) ─────────┼─ fit plan to timing ─ render (concurrency) ─┬─ frame check
    ├─ music pick ──────────────────────┘                                             ├─ cover + sheet (from frames)
    └─ title / caption / tags (cover text) ───────────────────────────────────────────┘─ approval
```

| Node | Inputs | Outputs | Expected time |
|---|---|---|---|
| research ‖ taste | topic, profile | brief, taste | 40–60 s (taste usually cached: 0 s) |
| plan (angle + hooks + strategy, merged) | brief, taste, angle, lessons | topic, 3 hooks, takeaway | 20–30 s |
| script | topic, brief, template | script | 25–40 s |
| factcheck ‖ safety | script, brief | verdicts | 30–45 s (brief facts reduce searches) |
| voice ‖ scene plan ‖ music ‖ meta | final script | voice + timing, plan, track, title/caption | 40–60 s |
| render | plan, voice, music | MP4 | 60–100 s (warm bundle, concurrency 4) |
| frame check ‖ cover/sheet | MP4 frames | fixes, cover | 30–60 s |
| **Total** | | | **≈ 4–6 min** (Phase 1+2), **≈ 3 min** stretch with a 8-vCPU render or chunked render |

## 3. Speed changes ranked by time saved per effort

| # | Change | Saves | Cost change | Quality risk |
|---|---|---|---|---|
| 1 | Remotion: `bundle()` once per job and reuse it for sheet + render + re-render; `--concurrency` = CPU count | 1–3 min | none | none (same codec, size, fps) |
| 2 | Voice ‖ scene plan ‖ music ‖ cover text (`Promise.all` in the video step; plan fitted to timing after) | 1–2 min | none | low: the plan already ignores timing |
| 3 | factcheck ‖ safety (both read the script; a rewrite re-runs both once) | 0.5–1 min | none | low |
| 4 | Merge hooks + strategy into one call (with E40 the outliers go anyway) | 0.5–1 min | −1 call | medium: blind compare 20 scripts |
| 5 | Cover + contact sheet from frames of the finished render, not new stills | 0.5 min | none | none |
| 6 | Prompt caching of fixed parts (channel profile, template rules, system prompt): Claude API `cache_control` needs a direct API path; the CLI path can't set it, OpenAI caches automatically ≥ 1,024 tokens | 5–15% of LLM time | −30–50% input cost on cached parts | none |
| 7 | Voice in parallel chunks (Google/Fish/Sarvam over HTTP, 2–4 at a time; Kokoro stays one process) with exact joined word timestamps | 20–60 s | none | low: check joins for clicks |
| 8 | Frame check on the contact sheet while the MP4 renders (it reads the sheet, not the MP4) | 30–60 s | none | none |
| 9 | Background uploads (Cloud Storage) while the next step runs | 10–30 s | none | none |
| 10 | Chunked parallel render (frame ranges, ffmpeg concat with `-c copy` on keyframe-aligned chunks) | 30–50% of render | none | medium: seams; test 5 videos |

## 4. Render options

| Option | Time for a 55 s 1080×1920 video (estimate) | Cost | Complexity | Machine |
|---|---|---|---|---|
| A. Local tuned (warm bundle, concurrency 4) | 60–100 s | $0 extra | low | e2-standard-4 (today) |
| B. Bigger VM (e2-standard-8 / c3-standard-8) | 35–60 s | about 2× the VM cost | none | 8 vCPU, 32 GB |
| C. Chunked parallel local | ≈ A − 30% | $0 | medium (seams, ffmpeg concat) | same VM |
| D. Cloud Run jobs (one task per chunk) | 20–40 s + 10–20 s start | Tier 1: $0.000018 / vCPU-s and $0.000002 / GiB-s, 1-minute minimum, 240,000 vCPU-s free a month (cloud.google.com/run/pricing, read 2026-12-19): about $0.01–0.03 a video | high: container with Chromium + the bundle | none extra |
| E. Remotion Lambda | 15–30 s | AWS Lambda + S3 (not verified: remotion.dev unreachable from this session) | high, and AWS is not in `tech-stack.md` | none |

**Recommendation:** A now (Phase 1), C or B if the target isn't met; D only if many users render at once. E needs the owner's OK for a new cloud and is not recommended.

## 5. Virality changes (Story 7)

- **Hooks:** the merged plan call returns 3 hooks; a cheap scoring call (or code + a cheap call) scores curiosity, clarity, first-1.5 s visual + words; the best is line 0 and the first scene shows its key word at frame 0.
- **Retention:** `video/src/pacing.ts` already cuts at each line and punches every 2–4 s; tighten to 1.5–3 s for Energetic/Clean, add a pattern interrupt at the twist, trim silences > 0.4 s (E31's todo), an open loop in line 1 paid off in the last line. **Loop ending:** today's rule (backend/CLAUDE.md "No loop ending") must change; offer it as an editing-style option, off for Classic.
- **Title, cover, first frame** written together in the cover-text node (cover text 3–5 words, checked in code).
- **Trend fit:** from E40's fresh brief.
- **Virality score** `viralitySchema`: `{ total: 0–100, hook, pacing, clarity, emotion, shareability (0–20 each), fixes: string[1–3], at }`, from one cheap call + pacing measured in code (cuts per second, dead air). Saved as `run.virality`, shown on the draft card next to the safety verdict; after day 3 the analytics step logs score vs. views (`ViralityCompared`) for tuning. The safety step (E28) still blocks clickbait wording.

## 6. Schema, checkpoint and workflow view

- `pipeline.ts`: steps become nodes `{ id, needs: string[] }`; a node starts when all `needs` are in `done`; at most N nodes at once (2 LLM, 1 render). `run.save()` is serialized (one writer) so parallel nodes never lose each other's keys; each node writes only its own keys (checked by the existing `writtenKeys` in `lib/checkpoint.ts`).
- `run.current` becomes `run.running: string[]` (the old field kept as the first item for older clients); `failed` stays one step; resume (E33) restarts the failed node and anything that needs it.
- Graph view (`frontend/src/lib/graph.ts`): parallel nodes side by side (same x column), several "running" at once; a time estimate ("about 2 min left") from the last 20 runs' medians per node.

## 7. Stories and phases

### S41.1 Measure where the time goes
Status: done (2026-12-20) · Phase 1
- [x] `timings` CLI + a table per step and sub-step (voice, plan, each LLM call, render, sheet, frame check, cover) from the last 20 runs, plus a fresh timed run; critical path marked. (`lib/timings.ts`, `npm run cli -- timings [--last 20] [--run <id>] [--json]`; sub-steps saved as `run.subTimings[step]`.)
- [x] `StepTimed` event (step, sub-step, ms, model, tokens, cache hit) and the total per video; baseline saved in `docs/perf/baseline.md`.
- Owner: the measured numbers wait for the VM (this container has no production runs): make one video, then paste `timings --run <id>` and `timings --last 20` into `docs/perf/baseline.md`.
- Also: every AI call now records its tokens in/out and cached tokens (Claude, OpenAI, Gemini).

### S41.2 Quick wins: render and parallel calls
Status: built (2026-12-20), owner check and real-run times pending (from S41.1's `timings` report on the VM) · Phase 1 · Depends on: S41.1
- [x] Warm bundle + `--concurrency`: `video/scripts/remotion.mjs` `warmBundle()` bundles once into `video/.bundle/<key>` (key: engine code + episode data by content, assets by size/time, the backend `src/lib` the engine imports; newest 3 kept, falls back to the entry point if bundling fails) and the sheet, render and cover (also edits and relayout) reuse it; `--concurrency` = every CPU (`RENDER_CONCURRENCY`: a number or %).
- [x] Voice ‖ scene plan in the video step (`Promise.allSettled`; the plan's reuse key no longer includes the voice length, which it never read); music stays after the plan (it needs the plan's mood; code, ~0 s). Cover text (title/caption/tags) is written beside the video step (`cover.startEarlyMeta`) and used by `cover` when its inputs didn't change.
- [x] factcheck ‖ safety: safety's AI call starts with the fact check (`safety.startEarlySafety`) and is used when the fact check left the words as they were; a rewrite is classified again. Mechanism: `lib/early.ts` (`startEarly`/`takeEarly`/`settleEarly`), started by `PipelineDeps.early` (cli.ts) while the video's writer is pinned; a single `step` starts nothing early; early work no step used still has its cost recorded on its step. (The full graph with parallel nodes is S41.3.)
- [x] Prompt caching: OpenAI calls send `prompt_cache_key` (a hash of model + instructions) and Live logs show cached tokens; Claude Code caches by itself on the CLI path; Gemini caches implicitly.
- [x] Same resolution, codec and fps (checked with ffprobe: H.264 1080×1920 30 fps, same frame count; stills byte-identical); before/after engine times in `docs/perf/s41.2-quick-wins.md` (render −21%, stills 3 s → 1 s).
- [ ] Before/after times of real runs (10 videos): `timings --last 20` on the VM before and after the deploy.

### S41.3 The pipeline as a graph
Status: built (2026-12-20), owner check pending · Phase 2 · Depends on: S41.2
- [x] Nodes with `needs` (`backend/src/lib/nodes.ts`: each step needs the one before it except `style` (none: runs beside research), `safety` (the script: runs beside the fact check) and `video` (fact check + safety + style); a recording's video needs the step before it). `runPipeline` starts every ready node in pipeline order, at most `MAX_PARALLEL` (2) at once (the render is one step, so it never runs twice); after a failure or pause nothing new starts and the steps already running finish.
- [x] Saves stay serialized (one process, one run object, synchronous file write, MongoDB saves queued); each step's checkpoint keeps only its own keys (a per-step view of the run records what it set), its own cost and a fingerprint from the steps it needs; the writer pin (`withWriter`) and S41.1's sub-step timings (`withSubTimings`) follow each step's own async work (AsyncLocalStorage).
- [x] A done step is made again when what it read changed (`REDO_WHEN`: the safety check, when the fact check rewrote the script; at most 2 times a run); its checkpoint keeps `inputKey`.
- [x] `run.running: string[]` (every step running now; `current` stays the first for older readers); resume, retries (E33), costs, the daily cost cap and the quota work as before (the pipeline order is still a valid order of the graph; "redo from a step" redoes it and every step after it).
- [x] The graph view: a Safety check node beside the fact check (same column), wires script → safety, fact check + safety + style → video; every step in `running` shows running; Your videos shows both stages ("Fact-checking… · Checking monetization safety…").
- [x] "About N min left" on Video generation: S41.6 (built).

### S41.4 Faster voice and scene plan
Status: built (2026-12-20), owner check with a real cloud voice pending · Phase 2 · Depends on: S41.2
- [x] Parallel voice chunks with exact timestamps: `video/tts/voice.py` fetches up to `--parallel` (4) lines at once for Google, Fish Audio and Sarvam (one chunk = one line, timed on its own and placed after the lines before it, so the timing file is identical to one-by-one: tested); Kokoro stays one process (CPU).
- [x] Plan fitted to timing: `fitPlan()` (`lib/scenePlan.ts`) after voice ‖ plan: a cue the timing can't find, or one less than `MIN_SHOW` (0.8 s) before its line ends, moves to the line's first word; scenes, props and words never change; the run notes what moved.
- [x] Asset cache, voices: each line's raw audio (and Kokoro's word tokens) in `video/tts/.cache/<hash>` keyed by engine + every setting that changes the sound + the spoken words (no key, no words in the name); an edit, retry or fact-check rewrite makes only the changed lines (no new cost); newest 4,000 lines kept, `cleanup` removes lines unused for 30 days; `--no-cache` turns it off; the run notes "N of M lines from the voice cache".
- [x] Music analysis: there is none today (the track is picked in code by mood, ~0 s), so nothing to cache.
- [ ] Before/after voice times from real runs (`timings`), with a Google/Fish/Sarvam key on the VM.

### S41.5 Faster render (chunked or bigger machine)
Status: built 2026-12-20, owner picks · Phase 2 · Depends on: S41.2
- [x] Chunked render tried on 5 videos (no seams) vs. a bigger VM: `RENDER_CHUNKS` (off by default) is 3–24% slower on 4 vCPU; 8 vCPU estimated 15–25% faster for 2× cost (`docs/perf/s41.5-render.md`)
- [ ] The owner picks (keep 4 vCPU, or `e2-standard-8`)
- [x] Cover and sheet from the render's frames: not done (the sheet is needed before the render; stills take ~1 s; an MP4 frame is a worse cover)

### S41.6 No waiting
Status: partly built (2026-12-20), owner check pending · Phase 2 · Depends on: S41.3
- [x] Only the final approval waits: the script review was removed in #92 (done), so the run goes straight to the approval step.
- [x] Background upload: the MP4 starts uploading when the final render is done (`framecheck` → `startEarlyUpload`, `lib/videofiles.ts`), while the cover is made; approval takes it only when it is the same file and version (`uploadKey`), else uploads it as before (`saveToBlob(…, preMp4)`).
- [x] "About N min left" on Video generation: `lib/eta.ts` `timeLeftMs` (the longest chain of steps still to do, each step's median over the last 20 timed runs; a running step counts what it has left), `api/state.ts` `timeLeft` (cached by the run list), shown in the status line. The pipeline records `run.pipeline` and `run.runningSince` for it.
- [ ] Warm job worker on the shared server (no cold start per video): needs the VM set-up, the owner's call.
- [ ] The owner's check: a real run with the time left and the early upload in its log ("uploaded while the cover was made").

### S41.7 Built to go viral
Status: partly built (2026-12-20), owner check pending · Phase 3 · Depends on: S41.3, E40 S40.2
- [x] Virality score (`lib/virality.ts`, `agents/virality.ts`, `prompts/virality.md`): five parts of 20. Pacing (a visual change every 1.5–4 s, dead air over 0.4 s between lines) and the hook (first line by 1 s) are measured in code from the voice timing; hook, clarity, emotion and shareability come from one cheap AI call inside the `cover` step. Saved as `run.virality` with 1–3 fixes (measured ones first). A failed call is a note: the video goes on.
- [x] The draft card shows the score, its parts and the fixes (`ui/ViralityCard.tsx`, `virality` on the draft).
- [x] Three hooks, scored and the best one used (`agents/hooks.ts`, `prompts/hookcandidates.md`, `prompts/hookscore.md`): with a research brief, one cheap call writes three candidates (one call, not three parallel ones: the same three, half the calls) and one call scores each 0–10 on curiosity, clarity and opening; the best is `run.hookPick` and the script opens with it. Without a brief or when a call fails, the script uses the bank as before.
- [x] Tighter retention pacing (`backend/src/lib/editing.ts`, `backend/video/src/pacing.ts`): Clean cuts every 2–3 s (was 3–4), Energetic every 1.5–2.5 s (was 2–3); the twist line gets a pattern interrupt on the first word after its cut (`twistLineOf`, `TWIST_DELAY`). Not built: trimming silences over 0.4 s (it changes the voice timing and every scene's start; needs its own story), and the open loop paid off at the end (a script change).
- [ ] Optional loop ending: changes a domain rule in `backend/CLAUDE.md`; waits for the owner's answer (section 9).
- [ ] Title, cover and first frame designed together: the cover text is written beside the video (S41.2), not yet with the first frame.
- [ ] Compared with day-3 views (`ViralityCompared` in the analytics step): needs real results.

### S41.8 Speed and quality targets
Status: partly built (2026-12-20) · Phase 3 · Depends on: S41.1
- [x] Targets in features.yml (`performance`: `targetMinutes` 5, `maxCostUsd` 0.5); `npm run cli -- timings --check` exits 1 when the median total time or median cost of the last 20 timed runs is over its target (`lib/timings.ts` `targetMisses`); the report shows the median cost.
- [ ] A nightly sample run that fails on +20% time or lower quality scores (needs a real run with keys; quality scores wait for S41.7).
- [ ] A New Relic dashboard of time, cost and scores.

## 8. Test plan

- 10 videos before and after each phase: English and Hinglish, 9:16 and 16:9, 2 templates (Classic Explainer, one more). Per video: total and per-step time, cost, frame check result, fact check, safety, virality score, and an owner side-by-side review of old vs. new (script, voice, visuals, edit). A phase passes only if time drops and no quality measure drops.

## 9. Open questions for the owner

- Allow a loop ending as an option (it changes a current domain rule)?
- OK to resize the VM (B) if Phase 1 misses 5 minutes, or go to Cloud Run jobs (D)?
- Merging hooks + strategy depends on E40; build E40 Phase 1 first (recommended), or E41 Phase 1 first (independent of E40)?
