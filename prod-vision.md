# Shorts Agent: product vision

> An AI pipeline that researches, writes, fact-checks, renders and schedules one YouTube Short at a time. A human approves every video from their phone. It learns from each video's results.

| | |
|---|---|
| Owner | [YOUR NAME] |
| Status | Phase 0 (planning) |
| Last updated | 3 Dec 2026 |
| Build plan (8-week timeline) | https://claude.ai/artifact/5JiurSyMGqHj4FCsbG7896 |
| User journey mockups (8 screens) | https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1 |
| Clickable journey (Play mode) | https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1#play-Main |
| Dashboard prototype (node graph + channel) | https://claude.ai/artifact/J7TTGgdkMxHC9UCjXg8MZL |
| Build backlog (epics → stories) | `backlog.md` (index) + `backlog/` (one file per epic) |
| Reference implementation | https://github.com/Amanshakya-code/BitsLogicReelAutomation |

---

## 1. Why this exists

I'm a software engineer building a YouTube Shorts channel next to a full-time job. Making a good Short by hand takes hours of research, scripting, fact-checking, editing, uploading, replying and analysing. Most of that is repeatable.

**Goal:** I spend about 10 minutes a day on the channel (approve, tweak, reply) and the system does the rest. Quality must improve over time because the system learns from real results.

**Not the goal:** mass-producing low-effort videos. YouTube demonetizes "inauthentic" content: generic, repetitive, template-based or mass-produced videos. Every design decision below favors fewer, better, varied videos over volume.

## 2. Channel profile

Lives in `backend/config.json`. Every agent reads it. Replace the bracketed values.

| Field | Value |
|---|---|
| Channel name | [CHANNEL NAME] |
| Handle | @[HANDLE] |
| Genre / niche | [e.g. Everyday tech, explained] |
| What every video does (one sentence) | [e.g. Each Short answers one "why does my gadget do that?" question in under a minute, with a twist most people get wrong.] |
| Audience | [e.g. Curious people 16–35 who use tech daily but aren't engineers] |
| Format | ~55-second explainer Short that ends with the full answer, animated, voiceover |
| Schedule | [e.g. Mon, Wed, Fri at 7:00 PM IST] |
| Voice of replies | Friendly, short, a bit nerdy, never salesy, max 2 sentences |
| Comment keyword → free guide | [e.g. GUIDE] → [GUIDE LINK] |

## 3. Success metrics

| Metric | Target (first 3 months) |
|---|---|
| My time per video | ≤ 10 min (approve + edits + replies) |
| Videos per week | 3, consistently |
| Fact-check failures that reach YouTube | 0 |
| Hit rate (≥ 3× channel median at day 3) | ≥ 1 in 8 |
| Flop rate (≤ 0.5× median) | trending down month over month |
| Pipeline success without manual fixes | ≥ 80% of runs |
| Claude usage | fits my plan without blocking my daily work |

## 4. The end-to-end workflow

Two schedules drive everything:
- **Daily run** (morning, e.g. 6:00 AM): steps 1–10, ending with a request for my approval.
- **Tick** (every 30 min): publish anything approved, handle comments, run day-3 analytics.

| # | Agent | What it does | Reads | Writes | AI? |
|---|---|---|---|---|---|
| 1 | Research | Finds outlier Shorts in the niche: views ≥ 3× that channel's median. Also measures my own channel's median. | config, YouTube Data API | run.outliers, channel-stats.json, discovered-channels.json | Light |
| 2 | Hooks | Extracts how each outlier opens and rewrites it as a reusable template for my niche | outliers, hook bank | hook-bank.json, content-map.json (status `proven`) | Yes |
| 3 | Strategy | Picks today's topic: proven, not made yet, obeys every lesson, has a twist people get wrong | content map, lessons, outliers, my stats | run.topic, content map (status `today`) | Yes |
| 4 | Script | 12–16 lines, 170–210 words, ~55 s, one line = one scene. Hook (a question it answers) → mechanism → twist (~line 9) → resolution → the takeaway as a complete last sentence | topic, best hooks, lessons | run.script | Yes |
| 5 | Fact check | Web-searches every factual claim. A major flag sends the script back (max 2 rewrites) | script | run.factcheck (flags + sources) | Yes + web |
| 6 | Style | Rotates visual styles so analytics can compare them | posted history | run.style | No |
| 7 | Video build | Builds the episode in the video engine: voice, word timing, music, scenes, captions | script, style | video project files | Yes (heaviest) |
| 8 | Frame check | A fresh Claude reviews a contact sheet of frames, fixes broken scenes, renders the MP4 | contact sheet | MP4 | Yes |
| 9 | Cover + caption | Title, description, tags, pinned comment, best frame as the cover | script, past titles | run.meta, cover.jpg | Yes |
| 10 | Approval | Sends the video to my phone (Telegram) with Approve / Edit. An edit is applied, re-rendered and sent again | MP4, meta | run.approved / run.editRequest | Edits only |
| 11 | Publish | Uploads to YouTube with a scheduled publish time, sets the thumbnail. Until the API audit passes: produces an upload pack instead | MP4, meta | posted.json, archive folder | No |
| 12 | Replies | Drafts replies to new comments in my voice. Keyword comments get the guide link. Never posts without my OK unless `reply.autoPost` is true | comments | reply-drafts.json | Yes |
| 13 | Analytics | At day 3 (and 7, 30) compares views with my channel median → hit / normal / flop | YouTube Data + Analytics API | posted.json stats snapshots | No |
| 14a | Remix (hit) | 3 new hooks for the same topic, remake added to the content map | hit video | hook bank, content map (status `remix`) | Yes |
| 14b | Lesson (flop) | One specific, testable lesson every future script must obey | flop + recent history | lessons.json | Yes |

The loop is what makes it improve: **research → make → measure → learn → research.**

## 5. User journey (mockups)

Canvas: https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1 (press Play to click through)

| # | Screen | When I see it | Mockup |
|---|---|---|---|
| 1 | Setup and connections | Once, at the start | https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1#artboard-Main |
| 2 | Live pipeline | Morning, if I want to watch the run | https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1#artboard-Pipeline |
| 3 | Script and fact-check review | Optional, clicked from the Script node | https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1#artboard-Script |
| 4 | Phone: approve today's Short | Every video, on Telegram | https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1#artboard-Approve |
| 5 | Phone: request an edit | When something is off | https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1#artboard-Edit |
| 6 | Phone: scheduled, or upload pack while the audit is pending | After approving | https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1#artboard-Scheduled |
| 7 | Comment reply drafts | A few times a week | https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1#artboard-Replies |
| 8 | Day-3 results and learning | After each video's day 3 | https://claude.ai/artifact/SSRsni3yuz4hsQ2yeEbVX1#artboard-Results |

**A normal day:** at 6 AM the run starts. Around 7 AM my phone shows "Today's Short is ready". I watch it, tap Approve or type an edit. It's scheduled (or I get an upload pack). Replies wait for me in the dashboard. Three days later I get "e42 is a hit, remake queued" or "flop, lesson saved".

## 6. Dashboard

Prototype: https://claude.ai/artifact/J7TTGgdkMxHC9UCjXg8MZL

One page, top to bottom:
1. **Channel profile card**: name, handle, genre, what every video does, audience, format, schedule, comment keyword.
2. **Four numbers**: my normal (median views of the last ~10 Shorts), subscribers gained in 28 days, hits and flops among the last checked videos, next upload.
3. **Today's run**: n8n-style node graph. Nodes light up as steps run; clicking a node shows its details (outliers, script, fact-check sources, video player, YouTube link). Buttons: Plan, Run, Tick.
4. **Channel**: views-per-Short chart (median and 3× lines), "what's working" by hook type and style (with the number of videos behind each), table of every Short, "needs you" list.

**How it works** (design: `architecture.md`): a React app (`frontend/`) talks to a small local Node API (`backend/`) that returns today's run file and the history as JSON (`/api/state`), and starts commands (`POST /api/cmd`). The page polls every 2 s. **The page never calls YouTube directly**; the tick job saves YouTube stats as snapshots, and the dashboard reads only those. Remote access: `cloudflared` tunnel **behind Cloudflare Access login** (the dashboard can start runs and approve uploads).

Not in scope: audience demographics, traffic sources, retention graphs. YouTube Studio does that.

## 7. Approval channel

**Telegram** for approval and edits: one bot token, video plays inline, two buttons, typed edits, no public server (the machine pulls updates). Videos ≤ 50 MB are sent directly.

Requirements:
- Only accept button taps and messages from my chat ID.
- Persist the Telegram update `offset` to disk so old messages are never replayed.
- Local fallback: `approve <episode>` command and an Approve button on the dashboard.

**Email (Gmail)**: notifications only (scheduled, day-3 results), optional.

## 8. Data and storage

| Kind | Examples | Where |
|---|---|---|
| Source (how a video was made) | script, episode scene code, timings, prompts, fact-check sources | Git |
| Masters | final MP4, cover | `archive/<year>/<episode-slug>/` inside a Google Drive synced folder (≈ 3–4 GB/year at 3 videos/week) |
| History | title, tags, YouTube ID, post time, hook type, style, stats at day 1/3/7/30, result | `backend/data/*.json`, moved to SQLite after ~100 videos |

Per-episode archive folder: `video.mp4`, `cover.jpg`, `script.json`, `meta.json`, `factcheck.json`, `stats.json`.

Delete: render temp files, raw voice WAVs, contact sheets (regenerable), research screenshots after 30 days.

## 9. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| Orchestration | Node.js 22 + TypeScript (run with `tsx`) | One CLI, one process per run |
| AI | Claude Code headless (`claude -p`) with Zod v4 schemas (`z.toJSONSchema`) | Sonnet for text agents, Opus only for the video build; no API key |
| Research | YouTube Data API v3 via `fetch` (optional browser mode with `@playwright/mcp`) | Default quota: 10,000 units/day; search is expensive, so cache |
| Fact check | Claude Code's built-in WebSearch + WebFetch tools | Sources stored per video |
| Video | Remotion v4 (React → MP4) in `backend/video/`, parameterised scene library | Free for individuals and companies up to 3 people |
| Voice | Kokoro TTS via the Python `kokoro` package (voice `af_heart`), word timestamps from its tokens; whisper.cpp (`@remotion/install-whisper-cpp`) as timing fallback | Open weights, Apache-2.0 |
| Music | Royalty-free tracks downloaded into `backend/video/public/music/<mood>/` | No AI music in v1 |
| Contact sheet + cover | Low-res Remotion render tiled with ffmpeg; `npx remotion still` for the cover | |
| Approval | Telegram Bot API | |
| Publish + analytics | YouTube Data API + YouTube Analytics API, OAuth (desktop app) | |
| Dashboard | Plain HTML/SVG + tiny Node server | React Flow only if a full editor is ever needed |
| Scheduling | launchd or cron on my personal machine | Machine must be awake |
| Storage | JSON files → SQLite; Google Drive for masters | |

The full per-agent tool list, including what **not** to use, is in `tech-stack.md`.

## 10. Constraints and risks

| Risk | Impact | Mitigation |
|---|---|---|
| YouTube API uploads from an unverified project are locked to Private, with no appeal | Can't auto-publish | Submit the API audit on day 1; upload packs (MP4 + paste-ready metadata) until it passes |
| YouTube "inauthentic content" policy | Channel-wide demonetization | Varied scene library and styles, my own commentary/voice where possible, strict fact-checking, 3 strong videos/week rather than daily filler |
| Claude usage on my plan | Pipeline blocks my daily work | Sonnet for text, Opus only for video; text agents daily, video 3×/week; log cost per step; upgrade plan if needed |
| Copying competitors | Strikes, low trust | Hooks are rewritten as templates; topics and scripts are original; never reuse others' footage or words |
| Wrong facts | Credibility | Fact-check agent with sources stored per video; I can see sources before approving |
| Dashboard exposed without login | Anyone can run or approve | Bind to 127.0.0.1; remote only via tunnel + Cloudflare Access |
| Running on a company laptop | Policy breach | Personal machine only |
| YouTube has no DMs | "Comment GUIDE and I'll send it" can't be private | The keyword reply is a public comment with the guide link |
| Instagram Reels / TikTok not built | Single platform | `publish.platforms` notifies "post by hand"; separate APIs and audits later |

## 11. Phases and milestones

Timeline board: https://claude.ai/artifact/5JiurSyMGqHj4FCsbG7896

| Phase | Weeks | Deliverable | Done when |
|---|---|---|---|
| 0 · By hand | 1 | Niche, profile, 3 Shorts made manually, channel created, API audit submitted | 3 Shorts posted |
| 1 · Foundations | 2 | CLI, Claude wrapper, run store with resume, config, prompts folder | `step hello` round-trips JSON and resumes |
| 2 · Text pipeline | 2–3 | Research, hooks, strategy, script, fact check | **M1:** `plan` produces a script I'd post |
| 3 · Video engine | 3–5 | Remotion template + scene library, Kokoro voice + timing, music, contact sheet, render | **M2:** script JSON → MP4 in < 5 min, no manual steps |
| 4 · QA + approval | 5 | Frame check, cover + caption, Telegram approve/edit loop | Edit request re-renders and re-asks |
| 5 · Publishing | 6 | OAuth, scheduled upload, thumbnail, upload-pack fallback, archive | **M3:** first video scheduled by the system |
| 6 · Feedback loop | 7–8 | Stats snapshots, day-3 verdicts, remix, lessons, reply drafts, guide keyword | A flop produces a lesson the next script obeys |
| 7 · Dashboard + schedule | 8 | Node graph + channel tab, launchd/cron, tunnel + login | **M4:** a full week runs with only phone approvals |

## 12. Open questions

- Final niche, channel name and handle?
- My own voice (recorded) or TTS? Recorded voice reduces "inauthentic content" risk.
- Post time that suits my audience (test 2–3 slots)?
- Free guide content for the comment keyword?
- When to add Instagram Reels / TikTok (needs separate APIs and audits)?
- LinkedIn workspace: see section 14 for its assumptions and open questions.

## 13. Glossary

- **Outlier**: a Short with views ≥ 3× its channel's median of recent Shorts. Proof that a topic + hook works.
- **Normal / median**: median views of my last ~10 Shorts. All verdicts are relative to it.
- **Hit / flop**: ≥ 3× / ≤ 0.5× normal at day 3.
- **Hook bank**: reusable opening lines with their source and performance.
- **Content map**: every topic with status `idea | proven | today | made | remix`.
- **Lesson**: one specific rule learned from a flop; every script must follow all lessons.
- **Run file**: `backend/data/runs/<date>.json`, the state of one daily run; powers resume and the dashboard.
- **Tick**: the 30-minute job that publishes, replies and runs analytics.
- **Upload pack**: MP4 + paste-ready title/description/tags/pinned comment + schedule time, used until the API audit passes.

## 14. Workspaces: Shorts & Reels and LinkedIn posts (Dec 2026)

Mockups (9 screens, clickable): https://claude.ai/artifact/8VN3nWiU4wstKAdQSjFM8f · Build: `backlog/E35-pick-a-workspace.md`, `backlog/E36-linkedin-posts.md`

**Pick a platform.** After sign-in the creator sees "Where do you want to grow today?" with two workspaces. Each has its own planner, drafts and approvals; one login, one plan, and the profile and voice are shared. The top-left menu switches between them.

| Workspace | What it is |
|---|---|
| YouTube & Instagram · Shorts & Reels | Everything in sections 1–13: research, script, voice, video, approval, publish. Unchanged. |
| LinkedIn · Posts (new) | A daily LinkedIn post in the creator's voice, from their own experience: planned on a calendar, drafted by AI, approved by the creator. |

**LinkedIn journey.**
1. **Profile** (once): upload the LinkedIn profile PDF (recommended: full experience, skills, education, About) or Connect with LinkedIn. The AI reads it once and captures headline, role, years, location, industry, career highlights, expertise and suggested content pillars, stored in MongoDB per user.
2. **Review what we captured**: fix anything, edit expertise and pillars, set voice and audience (language, tone, readers, never post about). Every post is written from this page.
3. **Post types and rhythm**: Text only, Image + text, PDF carousel, Multi-image, Poll; days to post (3–5 a week is a good start), draft-ready time, a daily "ask me for today's thought" time, reminders, and how to be told a draft is ready (email, Telegram).
4. **Content calendar**: add what to say on a day (type, topic, own thoughts). Empty posting days use the content pillars.
5. **Drafts**: the AI drafts each post the morning before; everything lands in Drafts first. Review, edit, refine with own thoughts (new version), change type, move, delete.
6. **Approval email**: "Your LinkedIn post for Mon 14 Dec is ready for your approval" with Review & approve and Refine with my thoughts; the buttons open the signed-in app on that draft.
7. **Approve and hand off**: approving hands the post to LinkedIn for the creator to publish: copy the text, download the image or PDF, open the LinkedIn composer, paste and post. Paste the post link back to mark it done.

**Rules.** No auto-posting in this phase: nothing reaches LinkedIn without the creator's approval and their own tap. Posts come from the creator's real experience and thoughts, never generic filler; the creator can edit or delete their profile any time.

**Success for this phase.** A creator sets up in about 3 minutes, approves a draft in under 2 minutes, and posts 3+ times a week for a month.

**Assumptions (to confirm with the owner).**
- LinkedIn's Posts API can only create published posts, not drafts inside the member's LinkedIn account. So this phase hands off with copy + open composer; one-tap "Publish to LinkedIn" through the API (`w_member_social`, Connect with LinkedIn) is the next phase.
- Sign In with LinkedIn (OpenID Connect) shares only name, photo and email, so the PDF upload (or a few typed lines) is the real profile source.

**Open questions.** AI images and PDF carousel design (S36.11) vs. the creator's own media first; Telegram approvals for LinkedIn; pricing of the LinkedIn workspace within the credit plans.

