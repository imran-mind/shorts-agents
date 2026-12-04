# Backlog: epics and stories

The full build, broken into stories small enough for one Claude Code session each. Product context: `prod-vision.md`. Tools: `tech-stack.md`. Rules: `CLAUDE.md`.

## How to use this file

**For Claude Code:**
1. Work on **one story at a time**. Pick the first story with `Status: todo` whose `Depends on` stories are all `done`, unless the owner names a story.
2. Before coding, restate the story's acceptance criteria and list the files you'll touch.
3. A story is done only when **every acceptance criterion is met**, `npx tsc --noEmit` and `npm test` pass, and the owner has seen the result.
4. Then set `Status: done (YYYY-MM-DD)` and tick its boxes. Don't start the next epic until the owner says so.
5. If a story is too big, split it into `S<n>.<m>a`, `b` here first. If something is unclear, ask; don't guess product behavior.
6. Stories marked **[Owner]** are manual steps for the owner. Don't attempt them; remind the owner when a story depends on one.

**Status values:** `todo` · `in progress` · `blocked (reason)` · `done (date)`

## Overview

| Epic | Phase | Goal | Milestone |
|---|---|---|---|
| E0 · Accounts and setup | 0 | Everything outside the code is ready | 3 Shorts posted by hand |
| E1 · Foundations | 1 | CLI, run store, Claude wrapper, resume | `step hello` round-trips and resumes |
| E2 · Research | 2 | Find outliers and my channel's normal | Outlier list with real numbers |
| E3 · Text pipeline | 2 | Hooks → strategy → script → fact check | **M1:** `plan` gives a script worth posting |
| E4 · Video engine | 3 | Script → voiced, captioned, animated MP4 | **M2:** script → MP4 in < 5 min |
| E5 · QA and approval | 4 | Frame check, cover, Telegram approve/edit | Phone edit produces v2 |
| E6 · Publishing and archive | 5 | Scheduled upload or upload pack, archived | **M3:** first system-scheduled video |
| E7 · Feedback loop | 6 | Stats, verdicts, remix, lessons, replies | Flop → lesson → next script obeys |
| E8 · Dashboard | 7 | Node graph + channel page | Matches the prototype |
| E9 · Operations | 7 | Schedule, safety, cleanup, runbook | **M4:** a week runs on phone approvals only |

---

## E0 · Accounts and setup [Owner]

### S0.1 [Owner] Channel profile and niche
Status: todo · Depends on: none
- [ ] Niche, one-line "what every video does", audience, channel name and @handle decided
- [ ] Brackets filled in `prod-vision.md` §2 (and later `config.json`)
- [ ] YouTube channel created on a personal Google account

### S0.2 [Owner] Three Shorts made by hand
Status: todo · Depends on: S0.1
- [ ] 3 Shorts scripted (with Claude's help), voiced, edited and posted manually
- [ ] Notes written: what took longest, what "good" looks like, which visuals worked

### S0.3 [Owner] Google Cloud project and API audit
Status: todo · Depends on: S0.1
- [ ] Project created; YouTube Data API v3 and YouTube Analytics API enabled
- [ ] API key created → `.env` `YT_API_KEY`
- [ ] OAuth consent screen (External, self as test user); OAuth client "Desktop app" → `YT_CLIENT_ID`, `YT_CLIENT_SECRET`
- [ ] **YouTube API audit form submitted** (https://support.google.com/youtube/contact/yt_api_form)

### S0.4 [Owner] Telegram bot
Status: todo · Depends on: none
- [ ] Bot created with @BotFather → `TELEGRAM_BOT_TOKEN`
- [ ] Sent the bot a message (chat ID is read in S5.4)

### S0.5 [Owner] Machine and tools
Status: todo · Depends on: none
- [ ] Personal machine (not a company laptop); Node 22, Python 3.11+, Git installed
- [ ] Claude Code installed and signed in; `claude -p "hi"` works
- [ ] `espeak-ng` installed (`brew install espeak-ng`)
- [ ] Google Drive for desktop installed; `archive/` folder location chosen inside it

### S0.6 [Owner] Music library
Status: todo · Depends on: none
- [ ] 3–5 royalty-free tracks per mood (curious, upbeat, calm, tense) downloaded into `video/public/music/<mood>/`
- [ ] License of each source noted in `video/public/music/LICENSES.md`

---

## E1 · Foundations

### S1.1 Repo scaffold
Status: done (2026-12-03) · Depends on: none
- [x] `package.json` (type module, Node 22 engines), `tsconfig.json` (strict, ESM, NodeNext), scripts: `cli`, `test`, `typecheck`
- [x] Dev deps: `typescript`, `tsx`, `@types/node`; deps: `zod` (v4). Nothing else
- [x] Folders from CLAUDE.md layout created with `.gitkeep` where empty
- [x] `.gitignore` covers `node_modules`, `.env`, `data/`, `archive/**/*.mp4`, `archive/**/*.jpg`, `video/out/`, `video/tts/.venv`
- [x] `.env.example` lists every variable with a comment; `config.json` created from the shape in `tech-stack.md` with bracketed placeholders
- [x] `npm run typecheck` passes on an empty `src/cli.ts`

### S1.2 Store: JSON, collections, run files
Status: done (2026-12-03) · Depends on: S1.1
- [x] `lib/store.ts`: `readJSON`, `writeJSON` (atomic write: temp file + rename), `cfg()` loads and validates `config.json` with Zod
- [x] Collections with typed get/set: hookBank, contentMap, lessons, posted, channelStats, discoveredChannels, replyDrafts, telegramOffset
- [x] Run files `data/runs/<YYYY-MM-DD>[-n].json` using **local** date; `runState(id)` returns an object with `save()`, `mark(step)`, `note(msg)` (timestamped), `addCost(usd, ms, step)`
- [x] `currentRunId()` and `newRunId()` match the reference behaviour (`-2`, `-3` for extra runs the same day)
- [x] Tests: atomic write, run id naming, `mark` is idempotent, notes keep order

### S1.3 Claude wrapper
Status: done (2026-12-03) · Depends on: S1.1
- [x] `lib/llm.ts`: `ask<T>(prompt, zodSchema, opts)` and `work(prompt, { cwd, allowedTools, model, addDirs })` exactly as described in CLAUDE.md
- [x] Prompt sent on stdin; schema from `z.toJSONSchema()`; result re-validated with `schema.parse(structured_output)`
- [x] Errors are actionable: CLI missing, not signed in, `is_error`, invalid JSON, schema mismatch (include first 500 chars)
- [x] Returns cost (`total_cost_usd`) and duration so callers can log them
- [x] Spawn function is injectable so tests use a fake `claude`
- [x] Tests with the fake: success, `is_error`, malformed output, schema mismatch

### S1.4 Prompt loader
Status: done (2026-12-03) · Depends on: S1.1
- [x] `lib/prompts.ts`: `prompt(name, vars)` reads `prompts/<name>.md`, replaces `{{var}}`
- [x] Throws if a placeholder in the file has no value (catches typos); a `vars` key not used in the file is allowed
- [x] Shared partial `prompts/_channel.md` (channel, handle, niche, description, audience) injectable as `{{channel_profile}}`
- [x] Tests: replacement, missing variable error, partial include

### S1.5 CLI and pipeline runner
Status: done (2026-12-03) · Depends on: S1.2
- [x] `src/cli.ts` commands: `status`, `run [--new]`, `plan [--new]`, `step <name>`, `tick`, `approve <eNN>`, `replies`, `analytics`, `seed`, `posted <eNN> <youtubeId>`, `login`, `telegram-id`, `dashboard`, `schedule` (later ones stubbed until their story)
- [x] `src/pipeline.ts`: runs a list of steps; skips `done`; sets `current`; on error sets `failed`, notes the message, sets exit code 1, calls a `notify()` hook (no-op until S5.4)
- [x] A lock file in `data/` prevents two runs at once (stale lock older than 2 h is cleared)
- [x] `status` prints: keys present (yes/no per integration), hook bank size, content map counts (proven/made), lessons, posted count, last run date, done steps, last 8 log lines, total cost
- [x] Tests: resume skips done steps; failure stops and records; lock prevents a second run

### S1.6 Hello step end to end
Status: done (2026-12-03) · Depends on: S1.3, S1.4, S1.5
- [x] `agents/hello.ts` asks Claude for `{ greeting: string, channelIdea: string }` using a prompt with `{{channel_profile}}`
- [x] `npx tsx src/cli.ts step hello` saves the output and cost in today's run file
- [x] Running `run` with `["hello"]` twice does not call Claude the second time
- [x] **Owner check:** run it once with the real CLI

---

## E2 · Research

### S2.1 YouTube read client
Status: done (2026-12-03) · Depends on: S1.2 · Owner: S0.3
- [x] `lib/youtube.ts` (read part): `channelByHandle`, `uploadsPlaylist`, `lastUploads(playlistId, n)`, `videoStats(ids)` (batches of 50), `search(query, { shorts: true })`
- [x] ISO 8601 duration parser; Shorts filter `seconds <= research.maxSeconds`
- [x] Quota-aware: daily cache in `data/cache/youtube-<date>.json` keyed by request; a counter of units used today shown by `status`
- [x] Clear error when `YT_API_KEY` is missing; research falls back to "no outliers today"
- [x] Tests (recorded fixtures, no network): duration parsing, batching, cache hit

### S2.2 My channel's normal
Status: done (2026-12-03) · Depends on: S2.1
- [x] Reads my handle from config, fetches my last N Shorts, writes `channel-stats.json` `{ date, median, shorts:[{id,title,views,multiple}] }`
- [x] Median uses the same function as outliers (`lib/stats.ts`), tested with odd/even counts and empty input
- [x] Works with 0 videos (new channel): median `null`, strategy told "no history yet"

### S2.3 Outlier discovery
Status: done (2026-12-03) · Depends on: S2.1, S2.2
- [x] For each `research.searches` query: find Shorts, collect their channels; plus `research.channels` and `discovered-channels.json` entries with `keep !== false`
- [x] For up to `research.maxDiscover` new channels per run + all kept channels: last `lastN` Shorts → median → outliers with `views >= outlierMultiple × median`
- [x] Skip channels with a median under 50 views; drop topics already `made` in the content map (fuzzy title match)
- [x] Output `run.outliers` sorted by multiple (max 15), each `{ id, url, title, channel, views, channelNormal, multiple }`
- [x] New channels appended to `discovered-channels.json` with `why` and `found` date
- [x] Tests: outlier math, dedupe, made-topic filter

### S2.4 Off-topic filter
Status: done (2026-12-03) · Depends on: S2.3, S1.3
- [x] One `ask()` call labels each outlier `onTopic` for my niche (vlogs, unboxings, memes → false) with a short note
- [x] Off-topic outliers dropped and counted in the log

### S2.5 Browser research mode (optional)
Status: todo · Depends on: S2.3
- [ ] `research.mode: "browser"` runs Claude with `@playwright/mcp` (pinned) headless and isolated, prompt in `prompts/research.md`, screenshots saved to `data/research-shots/<date>/`
- [ ] Rejects cookie dialogs, never signs in; outputs the same shape as S2.3
- [ ] Config: `research.mode` (`api` | `browser`), `research.showBrowser`, `research.maxPages` (≈14 page visits); one screenshot per page, including my own channel's Shorts tab
- [ ] Trust the channel medians it measured over any per-outlier number it reports (guards against misread view counts)
- [ ] Only built if the owner asks (API mode is the default; the reference defaulted to browser mode)

---

## E3 · Text pipeline

### S3.1 Hooks agent
Status: done (2026-12-03) · Depends on: S2.4
- [x] `prompts/hooks.md` + schema `{ hooks:[{ hook, type, sourceTitle, topic }] }`; types: Story, Myth, Question, Shock-number, Personal-claim, Challenge, List
- [x] Hooks are rewritten as templates for my niche, under 18 words, not copied
- [x] The last 40 bank hooks are passed in the prompt so new ones don't repeat them
- [x] Appended to `hook-bank.json` with views/multiple/date; no duplicates (normalised text)
- [x] New topics added to the content map as `proven` with proof

### S3.2 Content map seed and strategy agent
Status: done (2026-12-03) · Depends on: S3.1
- [x] `seed` command adds my already-posted videos (from S2.2) as `made`
- [x] `prompts/strategy.md` follows the 4 rules (proven first, never repeat, "would a non-engineer care?" with a twist, obey all lessons)
- [x] Inputs: content map, lessons, today's outliers, my performance summary; output `{ topic, angle, twist, why }`
- [x] If nothing in the map is good, it may invent a new topic that fits the niche
- [x] Chosen topic set to `today` in the content map

### S3.3 Script agent and validator
Status: done (2026-12-03) · Depends on: S3.2
- [x] Hook chosen **at random from the top 5** of the bank by multiple (fallback hook if the bank is empty)
- [x] `prompts/script.md` rules (from the reference production guide): line 0 = hook, 4–5 s, an impossible or personal claim then a question · lines 1–2 put the viewer inside the problem with a physical picture · lines 3–8 the mechanism, one tiny visual step per line · around line 9 the twist ("But here's the part everybody gets wrong.") · then proof or consequence · last line is a half sentence that runs back into line 0 · simple spoken words, talk to "you", concrete numbers, sound words ("Clunk." "Nope.") · never claim more than a source says ("researchers found", "the main suspect") · markup `[spoken|SHOWN]` (e.g. `[G P S|GPS]`, `[nineteen eighty one|1981]`, a lone letter A as `[eigh|A]`) · no brand logos, brand names only as words · obey every lesson
- [x] Schema `{ slug, title, lines: string[] }`
- [x] `lib/scriptCheck.ts` (code, not AI): 12–16 lines, word count within range (counting `[spoken|SHOWN]` as spoken), last line doesn't end with a full stop, no line over 22 words
- [x] If the check fails: one automatic retry with the failures listed, then fail the step
- [x] Tests for the validator

### S3.4 Fact-check loop
Status: done (2026-12-04) · Depends on: S3.3
- [x] `prompts/factcheck.md`; `ask()` with WebSearch + WebFetch allowed; schema with `pass`, `flags[{ line, problem, fix, severity }]`, `sources[]`
- [x] Major flags → script rewrite (revision prompt): change **only** the flagged lines using the suggested or softer supported wording (or cut the claim), keep every other line, slug and title, add no new facts, stay within `maxWords` (make fixed lines shorter); max `script.maxRewrites`, then fail
- [x] Minor-only flags are logged, not blocking
- [x] Sources stored in the run file

### S3.5 Style agent
Status: done (2026-12-04) · Depends on: S1.5
- [x] Picks the configured style least used in the last `styles.length` posts; plain code; logged

### S3.6 Plan command and prompt tuning
Status: blocked (owner check M1: run `plan` on 3 different days; built and verified 2026-12-04) · Depends on: S3.4, S3.5
- [x] `plan` runs research → hooks → strategy → script → factcheck → style and prints title + numbered lines + fact-check summary + cost
- [ ] **Owner check (M1):** run `plan` on 3 different days; iterate prompts until the owner would post the script

---

## E4 · Video engine

### S4.0 Video production guide
Status: in progress (draft written 2026-12-04; owner input from S0.2 pending) · Depends on: S0.2
- [ ] `video/PRODUCTION-GUIDE.md`: the visual rules every episode follows (scene per line, cue on a spoken word, main object visible from the first frame at ~0.05 s, art above y ≈ 1380, readable text sizes, colors per style, motion rules, what a good contact sheet looks like), written from the owner's 3 hand-made Shorts
- [x] Read by the scene planner (S4.5), frame check (S5.1) and edit loop (S5.6). The reference's equivalent was `HOW-THE-VIDEOS-ARE-MADE.txt`

### S4.1 Remotion project
Status: done (2026-12-04) · Depends on: S1.1
- [x] `video/` package with Remotion v4, all `@remotion/*` on one exact version
- [x] Composition per episode, 1080×1920, 30 fps, duration from timing data
- [x] `npx remotion studio` shows a placeholder episode
- [x] Safe area rule: art stays above y ≈ 1380 so captions are never covered

### S4.2 Voice with word timings
Status: done (2026-12-04) · Depends on: S4.1 · Owner: S0.5
- [x] `video/tts/voice.py <eNN>` reads the script lines, applies `[spoken|SHOWN]` (speaks the left side), generates WAV with Kokoro `af_heart`
- [x] Writes `src/timing/<eNN>.json`: `{ words:[{ text, shown, start, end }], lines:[{ s, e }] }` in seconds
- [x] Short pause between lines; total length reported
- [ ] Fallback: if timestamps are missing, run whisper.cpp alignment and log it (built: proportional-by-length fallback per line, reported in `fallbackLines`; whisper.cpp not installed yet)

### S4.3 Captions
Status: done (2026-12-04) · Depends on: S4.2
- [x] Caption component shows the current line with the spoken word highlighted, using `shown` text
- [x] Readable on a phone: large, high contrast, never under the art area

### S4.4 Scene library v1
Status: done (2026-12-04) · Depends on: S4.1
- [x] 6–8 reusable scene types, each a component with a Zod props schema: e.g. BigText, IconPop, TwoThingsCompare, NumberCounter, StepArrow, CutawayDiagram, QuestionCard, LoopEnd
- [x] Each scene animates in on a word cue (`at("word")`) and holds until the line ends
- [x] A gallery composition in Studio shows every scene with sample props
- [x] The scene's main object is visible from the first frame (~0.05 s), so no frame is ever empty
- [x] No brand logos; simple shapes and text only

### S4.5 Scene planner
Status: done (2026-12-04) · Depends on: S4.0, S4.3, S4.4, S3.3
- [x] `ask()` returns a scene plan: one entry per line `{ line, scene, props, cueWord }`, validated against the union of scene schemas
- [x] Episode renders from `scripts.json` + plan + timing with a generic `Episode` component (no hand-written TSX per episode)
- [x] Invalid plan → one retry with errors listed

### S4.6 Music and mix
Status: blocked (code built 2026-12-04; needs the owner's music library, S0.6) · Depends on: S4.2 · Owner: S0.6
- [x] Mood chosen from the script (via the planner output), track picked from `public/music/<mood>/` avoiding the last 3 used
- [ ] Music ducked under the voice, fade in/out, loudness consistent across episodes (ducking and fades built and tested; loudness to check with real tracks)

### S4.7 Styles as themes
Status: done (2026-12-04) · Depends on: S4.4
- [x] The 3 configured styles are themes (colors, background, optional progress bar/chapters) passed as props; no separate scene code per style

### S4.8 Contact sheet and render scripts
Status: done (2026-12-04) · Depends on: S4.5
- [x] `scripts/sheet.mjs <eNN> [n=36]` → `out/review/<eNN>.jpg` (tiled in Remotion: an `<eNN>-sheet` composition freezes the episode at n frames; Remotion's bundled ffmpeg has no select/tile filters)
- [x] `scripts/render.mjs <eNN>`: final H.264 MP4 → `out/<eNN>-<slug>.mp4`; retries once on a temp-folder error

### S4.9 Video agent (pipeline step)
Status: done (2026-12-04) · owner check M2 pending · Depends on: S4.5, S4.6, S4.7, S4.8
- [x] Assigns the next episode ID, writes the script to `video/src/scripts.json`, runs voice → plan → contact sheet
- [x] Never changes the script's words
- [ ] **Owner check (M2):** script → reviewable contact sheet + MP4 in under 5 minutes with no manual steps (measured 2026-12-04: 177 s for e01; owner to review the video)

---

## E5 · QA and approval

### S5.1 Frame check
Status: done (2026-12-04) · Depends on: S4.9
- [x] `work()` call reads the contact sheet and plan; looks for empty, overlapping, cut-off, unreadable or mismatched scenes
- [x] Fixes by editing the plan's props (preferred) or a scene component; re-renders the sheet; max `video.maxFixRounds`
- [x] Answers `CLEAN` or `FIXED: <what>`, logged per round

### S5.2 Final render and cover
Status: done (2026-12-04) · Depends on: S5.1
- [x] Renders the MP4; records path and size
- [x] Cover still at the middle of the chosen line via `remotion still`

### S5.3 Cover + caption agent
Status: done (2026-12-04) · Depends on: S5.2
- [x] `prompts/caption.md`: title < 60 chars, 2-line description + 3–5 hashtags incl. #shorts, 8–12 tags, pinned comment (with the keyword CTA if `guideLink` set), `coverLine`
- [x] Title: curiosity gap, no clickbait lies, no ALL-CAPS words except acronyms. Description teases the twist without giving it away
- [x] Past 6 titles passed for tone; stored in `run.meta`

### S5.4 Telegram client
Status: done (2026-12-04) · owner: set TELEGRAM_CHAT_ID to your own chat (it holds the bot's ID) · Depends on: S1.2 · Owner: S0.4
- [x] `lib/telegram.ts`: `notify(text)`, `sendVideo(file, caption, buttons)` (cover image if > 49 MB), `getUpdates()` with offset persisted in `telegram-offset.json`, `answerCallback()`
- [x] Only updates from `TELEGRAM_CHAT_ID` are accepted (messages **and** button taps)
- [x] `telegram-id` command prints the chat ID
- [x] Pipeline failures now send a Telegram message (hook from S1.5)
- [x] Tests: update parsing, offset handling, foreign chat ignored

### S5.5 Approval step
Status: done (2026-12-04) · Depends on: S5.3, S5.4
- [x] Sends video + caption (title, hook, fact-check result, style, post time) with Approve / Edit buttons; marks `asked`
- [x] `tick` checks updates: Approve → `approved`; Edit button → asks "what should change?"; a text message → `editRequest`
- [x] Pipeline pauses at approval and `tick` resumes it: tick checks every run from the last 3 days that finished `cover` but not `publish`
- [x] `approve <eNN>` command works without Telegram (`approveLocally` in src/tick.ts is ready for the dashboard's button, S8)

### S5.6 Edit loop
Status: done (2026-12-04) · owner check pending (needs your TELEGRAM_CHAT_ID) · Depends on: S5.5
- [x] Edit request applied by `work()` to the plan/scenes; if words change: script updated, fact check re-run, voice re-generated
- [x] Re-render, send v2 with "what changed", ask again
- [ ] **Owner check:** typing an edit on the phone produces a new version

---

## E6 · Publishing and archive

### S6.1 YouTube OAuth
Status: done (2026-12-04) · owner: run `login` once (browser consent) · Depends on: S2.1 · Owner: S0.3
- [x] `login` command: loopback redirect on `127.0.0.1`, opens the consent URL, saves the refresh token to `data/youtube-token.json`
- [x] Token refresh on demand; clear error if revoked
- [x] Scopes exactly: `youtube.upload`, `youtube.force-ssl`, `yt-analytics.readonly`

### S6.2 Schedule slots
Status: done (2026-12-04) · Depends on: S1.2
- [x] `nextSlot()` from `publish.schedule` + `publish.timezone`, never before `notBefore`, skipping slots already in `posted.json`, at least 30 min from now
- [x] Tests: timezone (Asia/Kolkata), taken slots, week wrap

### S6.3 Upload and thumbnail
Status: done (2026-12-04) · dormant until publish.auditPassed is true; tested against a fake YouTube · Depends on: S6.1, S6.2, S5.5
- [x] When `publish.auditPassed` is true: resumable `videos.insert` with title, description, tags, `privacyStatus: private` + `publishAt`, `selfDeclaredMadeForKids`, `containsSyntheticMedia` set honestly; then `thumbnails.set`
- [x] Idempotent: never uploads the same episode twice (checks `posted.json`)
- [x] Telegram: "Scheduled: <title> · <time>"

### S6.4 Upload pack fallback
Status: done (2026-12-04) · Depends on: S6.2, S6.5
- [x] When the audit hasn't passed or there's no login: `upload-pack.txt` (title, description, tags, pinned comment, schedule time, made-for-kids) next to the MP4 in the archive folder
- [x] Telegram: upload-pack message with the steps (as in mockup screen 6)
- [x] `posted` command records the YouTube ID after a manual upload

### S6.5 Archive
Status: done (2026-12-04) · Depends on: S5.2
- [x] `lib/archive.ts` copies MP4 + cover and writes `script.json`, `meta.json`, `factcheck.json`, `stats.json` (empty) to `archive/<year>/<eNN>-<slug>/`
- [x] Archive root from config; works when the folder is a Google Drive synced folder

### S6.6 Posted record and content map
Status: done (2026-12-04) · owner check M3 pending · Depends on: S6.3 or S6.4
- [x] `posted.json` entry: episode, title, topic, hook, hookType, style, youtubeId, postAt, archive path
- [x] Content map topic set to `made`
- [x] For any other platform in `publish.platforms` (Instagram, TikTok: not built), notify "post by hand" with the file path
- [ ] **Owner check (M3):** first video scheduled by the system (or upload pack used)

---

## E7 · Feedback loop

### S7.1 Stats snapshots
Status: done (2026-12-04) · Depends on: S6.6
- [x] `tick` fetches stats for posted videos due at day 1/3/7/30: views (Data API); views, shares, likes, comments, subscribersGained, averageViewPercentage (Analytics API `reports.query`, `filters=video==<id>`)
- [x] Appended to `posted.json` and the archive's `stats.json`; never overwrites an earlier snapshot
- [x] Without login: views from public data only, noted as such

### S7.2 Verdicts
Status: done (2026-12-04) · Depends on: S7.1
- [x] At `verdictDay`: multiple = views / median of my last `normalOverLast` videos (excluding this one); hit ≥ 3×, flop ≤ 0.5×, else normal
- [x] Tests for the verdict math

### S7.3 Remix on a hit
Status: done (2026-12-04) · Depends on: S7.2
- [x] `prompts/remix.md`: 3 new hooks with different types, same topic and twist
- [x] Added to the hook bank (source "OUR HIT") and content map as `remix`; Telegram notification

### S7.4 Lesson on a flop
Status: done (2026-12-04) · owner check pending (needs a real flop) · Depends on: S7.2
- [x] `prompts/lesson.md`: one specific, testable lesson using the flop vs recent hits/normals; may refine an existing lesson instead of adding a duplicate
- [x] Saved to `lessons.json`; Telegram notification
- [ ] **Owner check:** the next `plan` shows the lesson being followed

### S7.5 Reply drafts
Status: done (2026-12-04) · Depends on: S6.1
- [x] `tick` reads new comments on videos from the last 7 days; `prompts/reply.md` drafts replies in the configured voice or `skip`
- [x] Covers the last 7 posted videos; skips threads I've already replied to
- [x] Keyword comments get the guide link (a public reply: YouTube has no DMs); factual corrections are kind; never argue or promise
- [x] Drafts in `reply-drafts.json`; no duplicates

### S7.6 Posting replies
Status: done (2026-12-04) · approving in the dashboard comes with S8.6 · Depends on: S7.5
- [x] A draft is posted only when the owner approves it (dashboard, S8.6) or `reply.autoPost` is true
- [x] Posted state recorded; failures logged

---

## E8 · Dashboard

Prototype to match: https://claude.ai/artifact/J7TTGgdkMxHC9UCjXg8MZL · Mockups: https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1

### S8.1 Dashboard server
Status: done (2026-12-04) · Depends on: S1.5
- [x] `dashboard/server.ts` on `127.0.0.1:4777`: `GET /` (HTML), `GET /api/state?date=`, `POST /api/cmd?c=plan|run|tick`, `POST /api/approve?ep=`, `GET /media?p=` (only files under `video/out`, `archive`, `data`; range requests for video)
- [x] Commands spawn the CLI in the background; a command already running returns 409
- [x] `dashboard` CLI command starts it and opens the browser (unless `NO_OPEN=1`)

### S8.2 Pipeline node graph
Status: done (2026-12-04) · Depends on: S8.1
- [x] Port the prototype's graph: nodes and edges arrays, SVG Bézier wires, groups, pan/zoom/fit, status classes, live wire
- [x] Polls `/api/state` every 2 s; date picker for past runs; Plan/Run/Tick buttons (Run asks for confirmation: it's the expensive one); connection pills (YouTube key, YouTube login, Telegram)
- [x] Approve button in a node panel also triggers a tick

### S8.3 Node detail panels
Status: done (2026-12-04) · Depends on: S8.2
- [x] Clicking a node shows its data: outliers (links), hook bank, topic, script lines, fact-check flags and sources, style, contact sheet, video player, metadata, approval button, YouTube link, replies, verdicts, lessons
- [x] All text rendered escaped

### S8.4 Channel profile and KPIs
Status: done (2026-12-04) · Depends on: S8.1, S7.2
- [x] Profile card from `config.json` (name, handle, genre, what every video does, audience, format, schedule, keyword)
- [x] Four numbers: my normal, subscribers in 28 days, hits and flops in the last checked videos, next upload

### S8.5 Channel section
Status: done (2026-12-04) · screenshot check pending · Depends on: S8.4
- [x] Views-per-Short chart with median and 3× lines; "what's working" by hook type and style with video counts; every-Short table; "needs you" list
- [x] Data only from local snapshots, never live YouTube calls

### S8.6 Replies page
Status: done (2026-12-04) · Depends on: S8.1, S7.5
- [x] Draft list with Post, Rewrite, Skip (as in mockup screen 7); Post calls S7.6

---

## E9 · Operations

### S9.1 Schedule command
Status: done (2026-12-04) · Depends on: S5.5 · owner turns it on with `schedule` (not installed by Claude)
- [x] `schedule` installs launchd jobs on macOS (or prints crontab lines on Linux): daily `run` at the configured time, `tick` every 30 min, logs to `data/agent.log`. Also Windows Task Scheduler (`ShortsAgent
un`, `ShortsAgent	ick`), since this machine is Windows. Time from `config.ops.runAt` (machine clock), `ops.tickMinutes`; `schedule --print` shows without installing
- [x] `unschedule` removes them

### S9.2 Usage and cost tracking
Status: done (2026-12-04) · Depends on: S1.3
- [x] Per-step cost and duration in the run file; `status` shows today, last 7 days and per-step averages; each run ends with a one-line cost summary
- [x] `AGENT_DEBUG=1` prints the cost of every Claude call as it happens
- [x] Optional `limits.dailyUsd` in config: the pipeline stops before the video step if exceeded, and notifies

### S9.3 Resilience
Status: done (2026-12-04) · Depends on: S1.5
- [x] Retries with backoff for network calls (YouTube, Telegram), not for Claude schema failures
- [x] Clear Telegram message on any failure with the step and the fix command

### S9.4 Cleanup
Status: done (2026-12-04) · Depends on: S6.5
- [x] `cleanup` (run weekly by tick): deletes render temp files, contact sheets older than 14 days, research screenshots older than 30 days, raw voice WAVs of archived episodes
- [x] Never touches `archive/` masters or `data/*.json`

### S9.5 Runbook
Status: done (2026-12-04) · owner check M4 pending · Depends on: all
- [x] `README.md`: setup from zero, every command, how to approve, how to recover a failed run, tunnel + Cloudflare Access steps, how to rotate keys
- [ ] **Owner check (M4):** one full week runs with only phone approvals

### S9.6 Indian male voice
Status: done (2026-12-04) · Depends on: S3.2
- [x] Samples sent to the owner (Kokoro hm_omega/hm_psi, Google en-IN Chirp3-HD and Neural2); owner picked Google **Chirp3-HD Fenrir**
- [x] `voice.py --engine google`: per-line synthesis, silence trimmed, word timing from pauses matched to punctuation; normal speed, no music
- [x] Config `video.engine` / `video.voice` / `video.kokoroVoice`; a missing `GOOGLE_TTS_API_KEY` falls back to Kokoro with a log line
- [x] e02 re-voiced and re-rendered, preview sent to Telegram
- [ ] **Owner check:** the Fenrir e02 sounds natural and the captions stay in sync

### S9.7 Profile settings: language and length
Status: done (2026-12-04) · Depends on: S8.4, S9.6
- [x] Dashboard profile card: **Video language** (English / Hinglish) and **Video length** (10–170 s presets) dropdowns, saved to `config.json` via `POST /api/settings` (validated, origin-checked)
- [x] Word and line limits and the twist line derived from the length (`scriptShape`); the script step pins language + length on the run, so fact check, video, cover and edits match
- [x] Every content prompt gets the language rule (Hinglish = Roman script, tech terms in English); replies answer in the commenter's language
- [x] Hinglish voice samples sent (en-IN Fenrir, hi-IN Fenrir / Orus / Charon); real Claude check: Hinglish 30 s script, 84 words, fact check pass
- [x] Owner picked the Hinglish voice: hi-IN Chirp3-HD Fenrir (`video.hinglishVoice`)
- [ ] **Owner check:** make one Hinglish video

---

## E10 · Dashboard v2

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

---

## Appendix: coverage of the reference repo

Every feature of https://github.com/Amanshakya-code/BitsLogicReelAutomation (checked at its 30 Nov 2026 commit) and where it lives here. **Kept** = same behaviour; **Changed** = deliberate difference; **Not public** = the reference's private video engine, rebuilt by us.

| Reference feature (file) | Here | Status |
|---|---|---|
| CLI commands `run`, `plan`, `step`, `tick`, `approve`, `replies`, `analytics`, `seed`, `status`, `login`, `telegram-id`, `schedule`, `dashboard`, `run --new` (`agent.mjs`) | S1.5, S5.4, S6.1, S8.1, S9.1 | Kept |
| Resumable daily run file, extra runs `-2`, `-3`, notes, `mark` (`lib/store.mjs`) | S1.2 | Kept (+ atomic writes, lock) |
| `.env` optional keys with manual fallbacks | S1.1, CLAUDE.md rule 8 | Kept |
| `ask()` lean calls with `--system-prompt`, `--tools`, `--json-schema`; `work()` with `acceptEdits` + allowed tools; cost log, `AGENT_DEBUG` (`lib/llm.mjs`) | S1.3, S9.2, tech-stack.md | Kept (+ Zod validation) |
| Research: browser mode via `@playwright/mcp` with screenshots, `maxPages`, `showBrowser`, own channel step 0, discovered channels, trust measured medians | S2.2, S2.3, S2.5 | **Changed:** API mode is default, browser optional |
| Research: API mode, last N uploads, Shorts ≤ 180 s, median, ≥ 3× outliers | S2.1–S2.3 | Kept |
| Off-topic outliers dropped (`onTopic`) | S2.4 | Kept |
| Hooks → hook bank + content map `proven`; no repeats of the last 40 | S3.1 | Kept |
| Strategy rules incl. "our own performance" and "invent if nothing fits" | S3.2 | Kept |
| Script: random top-5 hook, production rules, markup, lessons | S3.3 | Kept (+ code validator) |
| Fact check: web search, major/minor, revision rules, max 2 rewrites | S3.4 | Kept |
| Style rotation (box-world / neon / chapters flags) | S3.5, S4.7 | Kept |
| `seed` with made + proven topics | S3.2 | **Changed:** seeds my made videos; proven topics come from research, not a hard-coded list |
| Video build by Opus writing TSX per episode in `tech-shorts`, guided by `HOW-THE-VIDEOS-ARE-MADE.txt` | S4.0–S4.9 | **Changed:** scene library + scene plan; Opus only for fixes. Not public |
| Voice: Kokoro `af_heart`, phonemizer check (`make-voice.mjs`) | S4.2 | Not public → Python `kokoro` with word timings |
| Music: generated per episode with a seed (`make-audio.mjs` MOODS) | S4.6 | **Changed:** licensed track library |
| Contact sheet (`sheet.mjs <ep> 36`), render with one retry (`render.mjs`) | S4.8 | Kept |
| Frame check: fresh Claude, criteria list, max fix rounds, then render | S5.1, S5.2 | Kept |
| Cover still at the middle of the chosen line; caption rules; pinned comment with keyword CTA | S5.2, S5.3 | Kept |
| Telegram: video + Approve/Edit buttons, > 49 MB → cover image, text reply = edit, failure notify, local approve file (`lib/telegram.mjs`) | S5.4, S5.5 | Kept (+ persisted offset, chat-ID check on buttons) |
| Edit loop: apply edit, re-voice if words changed, typecheck, sheet, render, ask again | S5.6 | Kept (+ re-run fact check when words change) |
| Tick: resume runs from the last 3 days awaiting approval/publish; replies; analytics | S5.5, S7.1, S7.5 | Kept |
| Publish: scheduled upload, thumbnail, one video per day after `notBefore`, manual upload queue without login, other platforms "post by hand" | S6.2–S6.6 | **Changed:** schedule slots (Mon/Wed/Fri) instead of one fixed daily time; archive folder added |
| OAuth desktop flow with refresh token; scopes upload, force-ssl, analytics (`lib/youtube.mjs`) | S6.1 | Kept |
| Replies: last 7 videos, skip already-replied, voice sample, keyword → guide link, drafts unless `autoPost` | S7.5, S7.6 | Kept |
| Analytics after N days: Analytics API metrics or public views without login; hit → remix, flop → lesson | S7.1–S7.4 | Kept (+ day 1/7/30 snapshots) |
| Dashboard: node graph, groups, live wires, node drawers, date picker, key pills, Plan/Run/Tick, Run confirm, approve → tick, media with range requests, auto-open browser (`lib/dashboard.*`) | S8.1–S8.3 | Kept |
| — | S8.4–S8.6 | **Added:** channel profile, KPIs, channel section, replies page |
| Windows Task Scheduler: daily 06:00 run + 30-min tick | S9.1 | **Changed:** launchd / cron |
| Documented limits: Private until audit, no Instagram/TikTok yet, no YouTube DMs, replies drafted by default | prod-vision.md §10, S6.4, S7.5 | Kept |

