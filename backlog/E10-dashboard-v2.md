# E10 · Dashboard v2

[← Backlog](../backlog.md)

**Phase:** 7+ · **Goal:** Pages, ideas by date, run modes, live terminal, settings · **Milestone:** The owner runs everything from the dashboard

Separate pages with a left sidebar and breadcrumb, a voice picker, ideas by date, run modes (on demand / scheduled, my ideas first and the AI fills gaps), and a live terminal.

### S10.1 Pages, sidebar and breadcrumb
Status: done (2026-12-04) · Depends on: S8.6
- [x] Pages: Profile & settings · Create videos · Video generation · Analytics · Comments, each at its own address (`#/profile` …), with the existing sections moved in
- [x] Left sidebar (active page, live dot while a video is made, connections), top icon bar under 860 px; breadcrumb `Shorts Agent › <page>`
- [x] Split into `index.html` + `static/` (app.css, core.js, one script per page); the page runs no inline script (CSP `script-src 'self'`)

### S10.2 Voice picker and connections
Status: done (2026-12-04) · Depends on: S10.1, S9.6
- [x] Profile & settings: **English voice** and **Hinglish voice** dropdowns (Google Chirp3-HD male voices, `VOICES` in settings.ts), saved to `video.voice` / `video.hinglishVoice`
- [x] Connections cards (YouTube key, YouTube login, Telegram, Google voice): what each is for and how to fix a missing one

### S10.3 Video ideas by date
Status: done (2026-12-04) · Depends on: S10.1
- [x] `data/ideas.json` (`store.ideas`): `{id, date, text, status: queued|making|made|failed, runId?, episode?, error?, movedFrom?}`
- [x] Create videos page: a 7-day strip with idea counts, any date via a date picker (default tomorrow), add ideas one per line (blank lines and repeats skipped, 300 characters max), Edit and Delete while waiting
- [x] Ideas over the day's cap are marked "moves to the next day"; `POST /api/ideas` (add / `action=edit|delete`) goes through the dashboard origin check

### S10.4 Run mode and the scheduler
Status: done (2026-12-04) · Depends on: S10.3, S8.7
- [x] Create videos: **Scheduled** (day chips, start time, up to N videos a day, default 3) or **On demand**; saved to `ops` (`POST /api/schedule`), with "Next: <day>, <time>"
- [x] `autorun [--date]`: that day's ideas in order up to the cap (each `making` → `made`/`failed`, a failure doesn't stop the rest), the rest move to the next day; no ideas → one AI-picked topic. Each video waits for approval on Telegram
- [x] The tick starts `autorun` in the background when due (chosen day, at or after the time, once a day, catches up after sleep); lock `data/autorun.lock`, log `data/logs/autorun-<date>.log`; a run that's busy makes the tick wait instead of failing
- [x] `schedule` installs only the tick and removes the old daily `run` job

### S10.5 Make a video now
Status: done (2026-12-04) · Depends on: S10.4
- [x] Create videos: a prompt box with **Generate video**, or **Let AI pick**; `POST /api/generate` starts `run --new [--topic "<prompt>"]` (the prompt is one argument, no shell; 300 characters max)
- [x] Refused while another dashboard job or a scheduled autorun is running; the page then opens Video generation

### S10.6 Live terminal
Status: done (2026-12-04) · Depends on: S10.5
- [x] Video generation: a black terminal with green monospace output of the running job (dashboard job, else the scheduled autorun, else the last one), `GET /api/log?since=` (64 KB at most per call)
- [x] LIVE header with what's running and since when, blinking cursor, steps bright, errors red, costs dim; follows the output unless you scroll up ("Jump to latest"), Copy; 1 s polls while live, 4 s idle
- [x] Phone width: no page scrolls sideways (e2e)

### S10.7 Cleaner sidebar and Video generation
Status: done (2026-12-04) · Depends on: S10.6
- [x] No connection pills in the sidebar (they live on Profile & settings)
- [x] Video generation: no run date picker (the schedule is on Create videos; the page shows the latest run); **Reset view** clears the selected step, fits the graph and goes back to the latest run

### S10.8 Ideas with a "+" button
Status: done (2026-12-04) · Depends on: S10.7
- [x] The big textarea is gone: a round **+** (top right of the day's list) opens a one-line input; Enter adds the idea and opens the next empty row, Esc or Cancel closes it; pasting several lines adds several ideas

### S10.9 Video settings form
Status: done (2026-12-04) · Depends on: S10.8
- [x] Video settings change nothing until **Save** (disabled until something changed, "Unsaved changes (n)", Discard); one `POST /api/settings`
- [x] **Voice engine** dropdown (Google Chirp3-HD, Kokoro) → `video.engine`; **Video engine** dropdown (Remotion, the only one today) → `video.renderer` (default `remotion`)

### S10.10 Editable, collapsible profile
Status: done (2026-12-04) · Depends on: S10.9
- [x] The channel card collapses; sections **Channel** (name, handle, niche, audience, description), **Posting** (slots, time zone) and **Comments** (keyword, guide link, reply voice) each have Edit → Save / Cancel
- [x] `POST /api/profile` validates one section (slots like "Mon 19:00", a known time zone, an https link) and writes only it to config.json

### S10.11 Read-only keys and first-visit setup
Status: done (2026-12-04) · Depends on: S10.10
- [x] Connections card: every `.env` key read-only and masked (`AIza••••••••7Qx2`), **Show / Hide**; Show (`POST /api/secret`) answers only a browser on this computer (loopback, no proxy headers, local Origin), never through the tunnel; the state never holds a full key
- [x] First visit with something not connected opens **Connect your accounts** (`#/setup`): steps per connection, **Sign in with Google** (`login`) and **Find my chat ID** (`telegram-id`) as dashboard jobs with their output; Skip / Done is remembered

### S10.12 Loaders on every save
Status: done (2026-12-04) · Depends on: S10.11
- [x] Every POST shows a thin progress bar at the top; the button that started it is disabled with a spinner and a working label (Saving…, Adding…, Approving…), for at least 300 ms so it never flickers, then goes back
- [x] One place (`send()` in `core.js`) does it for every page; background refresh pauses while a save is in flight so no form redraws half-saved

### S10.13 Collapsible sidebar
Status: done (2026-12-04) · Depends on: S10.12
- [x] A chevron button by the logo hides the sidebar to a 72 px icon rail (each icon keeps its name as label and tooltip) and shows it again; the content takes the width
- [x] Remembered on this browser; under 860 px (top icon bar) there is no toggle

### S10.14 Video drafts page
Status: done (2026-12-04) · Depends on: S10.13
- [x] Sidebar item **Video drafts** (`#/drafts`): a month calendar (Mon first, ‹ ›, today outlined, a count on each day with videos, arrow keys + Enter); opens on today, or the latest day with videos; `?date=` / `?ep=` pick a day
- [x] A card per finished video of that day: cover with Play (the MP4 plays in the card), title, episode · version · length, **Cost** (the run's Claude spend in $), **Made in** (measured step times; older runs ≈ from the run log), status badge, Approve while it waits, Open in YouTube Studio once uploaded
- [x] The pipeline saves each step's time in `run.timing`; `GET /api/drafts?month=` serves one month (only this page asks, every 5 s)

### S10.15 Review in the dashboard; every approval uploads a private copy
Status: done (2026-12-04) · Depends on: S10.14
- [x] Video drafts cards: **Approve** and **Reject** (asks first, optional reason saved in the approval history) while a video waits; `POST /api/reject` (`rejectLocally`); a rejected video is never published
- [x] Every approval (dashboard, Telegram, `approve`) reaches `publish`; before the audit it makes the upload pack **and** uploads the video to YouTube as private with no publish time (`uploadPrivate`, once per run, cover as thumbnail), with a Studio link on the card and on Telegram; no login: a note, the pack still comes; an upload error doesn't fail publish (`draft <eNN>` retries)
- [x] Without Telegram: Needs you, the approval step panel and the setup page point to Video drafts

### S10.16 Video drafts week strip
Status: done (2026-12-05) · Depends on: S10.15
- [x] Video drafts picks a day from one horizontal week (Mon–Sun) under the page title instead of the month calendar: the month and year on top (the picked day's), ‹ › move a week back or forward across month ends (same weekday), a count under each day with videos, today outlined
- [x] Keyboard: ←/→ a day (into the next or previous week), PageUp/PageDown a week, Home/End the week's ends, Enter picks; a week spanning two months shows both months' videos
- [x] The day's video cards below, full width; a phone shows the whole week without scrolling sideways

### S10.17 Live steps in Live logs
Status: done (2026-12-05) · Depends on: S10.16
- [x] Every Claude call streams (`stream-json`): Live logs show what it's doing as it happens (a start line with what the call is for, each web search, page read, file read or edit, command, MCP tool, a failed tool in red, "still working" while it thinks, and a done line with time, cost and tool count)
- [x] Research narrates each YouTube lookup: my channel, each search and its best hit, each new channel, each channel's normal and its outliers (★), skipped made topics; the run file's log keeps only the summaries
- [x] The terminal colours live lines: tools cyan, done and outliers green, failures red, waiting dim

### S10.18 Restart from the first step + a shorter graph
Status: done (2026-12-05) · Depends on: S10.17
- [x] Video generation has a **Restart** button: after a confirm naming the topic, it starts a new run from the first step (`POST /api/generate`, `run --new`) on the latest run's topic (the owner's typed topic, else the one it picked, else the AI picks); disabled while a job or autorun runs; the view resets; the old run's file stays
- [x] The graph and the step panel are shorter: up to 520 px / 60% of the window (was 640 px / 72%)
- [x] **Owner check:** the page looks right and Restart starts the run again from the first node
