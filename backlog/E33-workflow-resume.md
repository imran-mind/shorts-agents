# E33 · Resume a failed video from its last successful step (issue #45)

[← Backlog](../backlog.md)

**Phase:** 30 · **Goal:** Restart on a failed video goes on from the failed step, reusing every step that already succeeded (same script, same voice, no new cost) · **Milestone:** a video that failed at Video is retried and only Video, Render and Cover run again, with "Reused ✓" on the rest

**Codebase findings.** A video is one run file (`data/runs/<id>.json` in the user's data folder, mirrored to the MongoDB `videos` document), written after every step; the pipeline (`pipeline.ts`) already skips steps in `done`, and Retry ran `run --run <id>`. So steps were already resumed, but: nothing checked that a reused step's files (voice, timing, plan, render, cover) still existed; inside the video step a retry made the voice and the scene plan again (new audio, new cost); there was no "start over" or "redo from here", no preview of what is reused, no limit on retries, no error kinds, and nothing recorded per step besides time and cost. Each run already pins its template, writer, layout, editing style and language (E22, E23, E26, E31), so a resumed run uses the same choices; `pick()`/`resolve()` (E21) already fall back to the default when a pinned model was turned off.

**Design.** `lib/checkpoint.ts`: after each step `run.checkpoints[step]` = status, attempts, start/finish, ms, cost across attempts, an input fingerprint (hash of the earlier steps' output digests), the run keys it wrote with their digest, the files it made (path, size, sha256), or the error with its kind (`retryable` / `permanent`) and a plain reason. `resumePlan()` picks where a retry starts (resume: the first step not done or the first done step whose files are missing or changed; from: a chosen finished step; restart: the first) with what is reused, what runs again and an estimate from what those steps cost and took. `applyRetry()` takes the re-run steps out of `done` (their checkpoints marked replaced), clears the failure and counts the retry.

### S33.1 A checkpoint for every step
Status: done (2026-12-11)
- [x] When a step succeeds its checkpoint is saved before the next starts: keys it wrote + digest, files with size and checksum (voice, timing, plan for Video; the MP4 for Render; the cover; the recording's voice for Transcription); small outputs stay in the run file, large ones are files whose path, size and sha256 are recorded.
- [x] Each checkpoint has status, attempts, started/finished time, ms, cost, error (message, kind, reason) and an input fingerprint.
- [x] The run file lives in the user's data folder (the VM's disk volume), so checkpoints survive restarts and redeploys.

### S33.2 Retry from the failed step
Status: done (2026-12-11) · Depends on: S33.1
- [x] Retry finds the first failed or unfinished step, checks every earlier finished step's files (exists, checksum; a Cloud Storage copy counts as there) and goes on from there, reusing the rest.
- [x] A finished step whose files are missing or changed runs again from there, and the run log and the preview say which.
- [x] Inside the video step a retry reuses the voice and the scene plan made from the same words and voice settings (`run.videoParts`), so the audio is the same and nothing is paid twice.
- [x] A resumed run uses the choices pinned on it (template, writer, layout, editing, language); a pinned model that has since been turned off falls back to the default (E21).

### S33.3 Parallel and per-item resume
Status: todo · Depends on: S33.2
- [x] The voice and the scene plan, the two parts of the video step, are reused separately.
- [ ] Per-scene items: the pipeline has no per-scene generation (no AI images or clips per scene yet, see E31/E32 todo), so item-level resume waits for one.

### S33.4 Retry options in the dashboard
Status: done (2026-12-11) · Depends on: S33.2
- [x] A failed video's card shows the reason in plain words ("Video failed: a service was down or unreachable") and **Retry from [Video]**.
- [x] ⋯ → **Start over from the beginning** and **Redo from [step]** for each finished step (downstream checkpoints are marked replaced).
- [x] Before anything starts: what is reused (✓, no new cost), what runs again, and the estimated cost and time of only that part (`GET /api/retry/plan`).

### S33.5 Safe resumes
Status: done (2026-12-11) · Depends on: S33.2
- [x] One run per video: a second Retry (double click, another tab) answers 409 "Already running"; the pipeline's file lock stays the last word.
- [x] Redoing a step makes every step after it run again; a changed file (checksum) re-runs its step and the ones after.
- [x] Retryable errors (timeouts, rate limits, 5xx, network) are tried once more after a pause before the step is marked failed (`ask()` already retries AI calls twice); permanent ones (missing key, policy, fact check) show what to change.
- [x] At most 5 retries per video; then "start a new video, or contact support".
- [x] Uploads stay idempotent as before (publish keeps its YouTube id and never uploads twice).

### S33.6 Cost and quota
Status: done (2026-12-11) · Depends on: S33.2
- [x] Reused steps add no cost; the cost shown is everything spent across attempts, with "(includes N retries)".
- [x] Retry, Redo and Start over reuse the same run: never a new video for the daily quota.

### S33.7 Cleanup and observability
Status: todo · Depends on: S33.2
- [x] Events: `WorkflowResumed` (fromNode, reusedNodes, attempt, mode), `NodeRetried`, `NodeReused`, `CheckpointMissing` (docs/observability/events.md).
- [x] Deleting a video deletes its run file and episode files, which are its checkpoints.
- [ ] Retention days for failed videos' checkpoints (TODO(owner): how many days) and a New Relic widget for the most failing steps and resume success rate.
