# E25 · One workflow per video (issue #21)

[← Backlog](../backlog.md)

**Phase:** 22 · **Goal:** every video a creator starts has its own workflow, listed in Video drafts with its own progress, and opens on its own · **Milestone:** two videos, one failed and one being made, each show their own state, and opening either shows only its own steps and log

Root cause (findings, 2026-12-10):
- Each video already has its own state on the backend: one run file per video (`data/runs/<id>.json`: done steps, the current step, failure, log, costs, timing), saved after every step, also in MongoDB's `videos` collection. Nothing is kept in memory or localStorage.
- The Video generation page read `GET /api/state` with no run id, so it always showed the **latest** run, and Video drafts listed only **finished** videos (`render.mp4`). That's why only one video's workflow could be seen.
- A user's videos are made one at a time on the shared server (the line, E17); the rest wait with their place. Live updates are polling (2–5 s), the dashboard's one mechanism: no WebSocket or SSE server to add, and each view polls only its own data.

### S25.1 Each video's own workflow page
Status: done (2026-12-10) · Depends on: S11.4
- [x] `/dashboard/runs?run=<runId>` shows that video's steps, run log and step outputs (`/api/state?date=<runId>`); the address works on refresh and as a bookmark.
- [x] Opening another video clears the last one at once (nothing stale flashes) and ignores answers that arrive late for the old one.
- [x] The page says whose workflow it is and links back to all your videos.

### S25.2 Every video in Video drafts, in progress too
Status: done (2026-12-10) · Depends on: S25.1
- [x] `GET /api/videos`: every video started in the last 30 days, newest first: queued (with its place), making (its step, "Writing the script…", and progress %), completed (its draft status) or failed ("Failed at fact-checking", the error).
- [x] Video drafts → "Your videos": tabs All · In progress · Completed · Failed with counts; each card shows the title or topic, 9:16 / 16:9, the start time (AM/PM), its stage, a progress bar and a pulsing dot while it's made; updated every 3 s.
- [x] A card opens that video's workflow; the tab is kept in the address, so Back returns to it.

### S25.3 Retry a failed video from where it stopped
Status: done (2026-12-10) · Depends on: S25.2
- [x] Retry on a failed card → `POST /api/retry?run=<id>` → `run --run <id>`: the steps it already did are skipped and not paid for again.

### S25.4 Cancel a video being made, and a notice when each one ends
Status: done (2026-12-29) · Depends on: S25.2
- [x] Cancel a video being made from its card or page (with a confirmation); a waiting one can already be cancelled (E17).
- [x] An in-app notice when each video completes or fails, linking to it (Telegram already tells when it's set up).
- Built in the new app only (owner, 2026-12-29). Cancel also covers a waiting video, gives the use back and returns to the story.
- Open for the owner: videos per user at the same time by plan (today one per user, `JOBS_PARALLEL` across users).
