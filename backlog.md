# Backlog: epics and stories

The full build, broken into stories small enough for one Claude Code session each. Product context: `prod-vision.md`. Design: `architecture.md`. Tools: `tech-stack.md`. Rules: `CLAUDE.md`.

## How to use this file

**For Claude Code:**
1. Stories live in one file per epic in [`backlog/`](backlog/) (table below). Work on **one story at a time**. Pick the first story with `Status: todo` whose `Depends on` stories are all `done`, unless the owner names a story.
2. Before coding, restate the story's acceptance criteria and list the files you'll touch.
3. A story is done only when **every acceptance criterion is met**, `npx tsc --noEmit` and `npm test` pass, and the owner has seen the result.
4. Then set `Status: done (YYYY-MM-DD)` and tick its boxes. Don't start the next epic until the owner says so.
5. If a story is too big, split it into `S<n>.<m>a`, `b` in its epic file first. If something is unclear, ask; don't guess product behavior.
6. Stories marked **[Owner]** are manual steps for the owner. Don't attempt them; remind the owner when a story depends on one.

7. A new epic gets a new file `backlog/E<nn>-<slug>.md` (same layout: title, link back here, Phase/Goal/Milestone line, stories) and a row in the table below. Keep the **Done** column (done stories / all stories) in step with the files: `npm test` checks it.

**Status values:** `todo` · `in progress` · `blocked (reason)` · `done (date)`

## Epics

| Epic | Phase | Goal | Milestone | Done |
|---|---|---|---|---|
| [E0 · Accounts and setup [Owner]](backlog/E00-accounts-and-setup.md) | 0 | Everything outside the code is ready | 3 Shorts posted by hand | 0/6 |
| [E1 · Foundations](backlog/E01-foundations.md) | 1 | CLI, run store, Claude wrapper, resume | `step hello` round-trips and resumes | 6/6 |
| [E2 · Research](backlog/E02-research.md) | 2 | Find outliers and my channel's normal | Outlier list with real numbers | 5/6 |
| [E3 · Text pipeline](backlog/E03-text-pipeline.md) | 2 | Hooks → strategy → script → fact check | **M1:** `plan` gives a script worth posting | 6/7 |
| [E4 · Video engine](backlog/E04-video-engine.md) | 3 | Script → voiced, captioned, animated MP4 | **M2:** script → MP4 in < 5 min | 8/10 |
| [E5 · QA and approval](backlog/E05-qa-and-approval.md) | 4 | Frame check, cover, Telegram approve/edit | Phone edit produces v2 | 6/6 |
| [E6 · Publishing and archive](backlog/E06-publishing-and-archive.md) | 5 | Scheduled upload or upload pack, archived | **M3:** first system-scheduled video | 6/6 |
| [E7 · Feedback loop](backlog/E07-feedback-loop.md) | 6 | Stats, verdicts, remix, lessons, replies | Flop → lesson → next script obeys | 6/6 |
| [E8 · Dashboard](backlog/E08-dashboard.md) | 7 | Node graph + channel page | Matches the prototype | 6/6 |
| [E9 · Operations](backlog/E09-operations.md) | 7 | Schedule, safety, cleanup, runbook | **M4:** a week runs on phone approvals only | 7/7 |
| [E10 · Dashboard v2](backlog/E10-dashboard-v2.md) | 7+ | Pages, ideas by date, run modes, live terminal, settings | The owner runs everything from the dashboard | 18/18 |
| [E11 · Frontend / backend split](backlog/E11-frontend-backend-split.md) | 8 | `backend/` (pipeline + JSON API) and `frontend/` (React dashboard), each with its own CLAUDE.md | The dashboard runs as two servers and every page works as before | 9/9 |
| [E12 · MongoDB persistence](backlog/E12-mongodb-persistence.md) | 9 | Users, profile + settings and videos (with paths) in MongoDB; `config.json` fallback | Settings and videos persist in MongoDB per user | 4/4 |
| [E13 · Login with an email code](backlog/E13-auth-email-otp.md) | 10 | Email OTP login (Gmail SMTP), users and sessions in MongoDB, every API route behind a session | With MongoDB and SMTP set, nothing opens without signing in | 6/6 |
| [E14 · Every user has their own channel](backlog/E14-multi-user.md) | 11 | Each login is its own user: their YouTube (Connect YouTube), profile, runs, videos, keys; Claude on the owner's API key; the tick for every user | Two people sign in and each sees only their own channel and videos | 8/9 |
| [E15 · Deploy to Google Cloud](backlog/E15-deploy-gcp.md) | 12 | One VM with Docker + Caddy, CI/CD on GitHub Actions (keyless), videos in Cloud Storage deleted 1 day after done | A push to main deploys; videos play from the bucket and are deleted a day after done | 7/8 |
| [E16 · Each user brings their own keys and picks their AI](backlog/E16-own-keys-and-ai.md) | 13 | Every user, the owner too, edits their own keys in Profile → Connections (YouTube app, Claude, OpenAI, Telegram; encrypted in MongoDB) and picks Claude or OpenAI and a model | A second user picks OpenAI and their videos are written on their own key | 6/6 |
| [E17 · Open Shorts Agent to anyone](backlog/E17-open-to-anyone.md) | 14 | Anyone signs up (daily caps), checks their own keys, waits in a fair line for the shared server, within a daily limit, with jobs locked to their own files | A new email signs up, checks its keys and gets a video queued behind another user's | 6/6 |
| [E18 · Your own voice](backlog/E18-own-voice.md) | 15 | Each user clones their own voice once (Fish Audio or Sarvam) and every later video speaks with it | A user reads the paragraph and the next video is in their voice | 10/10 |
| [E19 · Just connect YouTube](backlog/E19-just-connect-youtube.md) | 16 | A user only presses Connect YouTube: the site's shared Google app does research, uploads and stats on their channel, within a fair share of the site's quota | A new user with no keys connects their channel and a research run works | 11/11 |
| [E20 · Let's Go Social landing page](backlog/E20-landing-page.md) | 17 | A public landing page at `/` that explains in 5 seconds what Let's Go Social is; the app behind `/login` and `/dashboard/*` | `/` shows the landing page, `/login` matches it, `/dashboard/*` is protected | 6/6 |
| [E21 · Feature flags and settings config](backlog/E21-feature-config.md) | 18 | One committed file decides the providers, models and sections the site offers; the cheapest are the defaults and the site's keys pay, so a user only connects YouTube | A new user sees only Connect YouTube and the AI choice; a video runs on Haiku, Sonnet and Fish/Kokoro | 8/8 |
| [E22 · Video layout: 9:16 Reel or 16:9 Desktop](backlog/E22-video-layout.md) | 19 | Creators pick 9:16 (Shorts, Reels, TikTok) or 16:9 (YouTube, web); every part of the video is laid out for the chosen frame | The same script renders as a designed reel and a designed desktop video | 7/8 |
| [E23 · Multi-LLM: pick the AI per video, retries and fallback](backlog/E23-multi-llm.md) | 20 | Creators choose which AI writes each video; generation keeps working when a provider fails; each cost says which model it paid | A video written with Gemini whose fact check fell back to Claude shows both on its draft | 5/8 |
| [E24 · Daily video quota for the beta](backlog/E24-daily-video-quota.md) | 21 | Testers get a few videos a day each, which the owner raises or lowers for anyone; the owner has no limit | A tester with limit 1 is stopped on the second video with a clear message, and the owner raises them to 3 from Admin → Users | 6/6 |
| [E25 · One workflow per video](backlog/E25-per-video-workflow.md) | 22 | Every video a creator starts has its own workflow, listed with its own progress in Video drafts | A failed and a running video each show their own state, and each opens on its own | 3/4 |
| [E26 · Video templates by channel category](backlog/E26-video-templates.md) | 23 | A creator picks their channel category and a template, and every new video follows its style | The same topic with three templates gives three different videos; changing the template leaves made videos as they were | 6/8 |
| [E27 · Professional on every phone and tablet](backlog/E27-mobile-first.md) | 24 | Every page feels like a polished app on phones and tablets; desktops unchanged | mobile.spec.ts passes at 360–1280 px and the owner runs the dashboard from a phone for a day | 5/6 |
| [E28 · Monetization-safe, original content](backlog/E28-monetization-safety.md) | 25 | Every video is checked for originality, sensitive advice and disclosure, and the creator adds their own angle and reviews the script | A copy of an earlier video is flagged High risk with a fix; a creator edits and approves a script before its video is made | 7/9 |
| [E29 · Security hardening for the public launch](backlog/E29-security-hardening.md) | 26 | No Critical or High finding open at launch, defence in depth, and CI that stops regressions | `docs/security/audit-report.md` has no open Critical/High; the security job and cross-user tests pass on every pull request | 5/8 |
| [E30 · Observability with New Relic](backlog/E30-observability.md) | 27 | The pipeline, AI cost and the business are visible in New Relic, with alerts | One video is found by its runId in under a minute; the dashboards fill on prod | 4/9 |
| [E31 · Pro-editor motion quality](backlog/E31-pro-editing.md) | 28 | Every video feels cut by a skilled editor: smooth motion, a hook in the first second, a change every 2–4 s, kinetic captions | In a side-by-side review the owner prefers the new videos to the classic ones | 5/10 |
| [E32 · Recording Studio: your recording, animated](backlog/E32-recording-studio.md) | 29 | A creator uploads a recording and gets an animated video over their real voice | An English and a Hindi talking-head recording each become a draft the creator would post | 8/10 |
| [E33 · Resume a failed video from its last successful step](backlog/E33-workflow-resume.md) | 30 | Retry goes on from the failed step, reusing every finished one (same script and voice, no new cost); start over or redo from a step | A video that failed at Video retries only Video, Render and Cover | 5/7 |
| [E34 · Download pack for manual uploads](backlog/E34-download-pack.md) | 31 | A finished video downloads with its thumbnail and ready-to-paste YouTube and Instagram text | An English and a Hindi video download as a ZIP with readable metadata.txt; another user can't download them | 6/6 |
| [E35 · Pick a workspace: Shorts & Reels or LinkedIn](backlog/E35-pick-a-workspace.md) | 32 | After sign-in a platform picker: YouTube & Instagram (the Shorts studio) or LinkedIn posts; switch any time | A user opens LinkedIn from the picker, switches back to Shorts, and the next sign-in opens where they were | 2/2 |
| [E36 · LinkedIn posts in your voice, approved by you](backlog/E36-linkedin-posts.md) | 33 | Profile from the LinkedIn PDF, post types and rhythm, a content calendar, AI drafts, refine/edit/delete, an approval email, and a hand-off to LinkedIn (no auto-posting) | A user plans a week, approves Monday's draft from the email and posts it from the hand-off screen | 11/14 |
| [E37 · Admin model overrides and cost view](backlog/E37-admin-model-overrides.md) | 24 | The owner sets a user's voice and AI model (admin override > user > default), sees each user's cost, from a Manage drawer | An overridden user's next video uses the admin's model; costs match their draft cards | 4/7 |
| [E38 · 3D Gadget Showcase template](backlog/E38-3d-gadget-showcase.md) | 26 | Gadget input, reviewed specs with sources, a 2.5D rotating product with spec call-outs synced to the voice; true 3D later | A phone showcase in Hinglish renders with only reviewed specs, call-outs on time | 5/8 |
| [E39 · Simpler video making](backlog/E39-simpler-video-making.md) | 27 | Make a video now uses the saved Video settings (no Write with, Layout, Template pickers) and no video waits for a script review | A video from Make a video now runs to the end and arrives for final approval | 2/2 |
| [E40 · Web research stories, creator taste, unique videos](backlog/E40-web-research-stories.md) | 28 | Web research with sources replaces outlier research; the creator's taste shapes the story; two users with the same topic get different videos | 3 topics × 3 users: sourced facts, different videos | 2/6 |
| [E41 · Fast video workflow, built to go viral](backlog/E41-fast-video-workflow.md) | 29 | Parallel steps, a tuned render and no waiting cut ~17 min to under 5 with the same quality, plus a virality score | 10 videos under 5 min, quality same or better | 1/8 |
| [E42 · Bring your own script](backlog/E42-bring-your-own-script.md) | 30 | Paste a script of up to 2:58 (178 seconds): the AI doesn't write it, the fact check reports on it and the video is made from the exact words | A pasted 60 s, 150 s and 178 s script (English, Hinglish): the 178 s one is accepted, one over 178 s is stopped, the others render with the words unchanged | 0/6 |
| [E43 · AI faceless story template](backlog/E43-ai-faceless-story.md) | 31 | A template that tells the script with up to 12 AI pictures, camera moves and crossfades | A Hinglish AI topic renders end to end in mock mode for $0.00, in under 5 minutes | 4/5 |
| [E44 · LinkedIn posts as cards](backlog/E44-linkedin-post-cards.md) | 32 | The content calendar becomes paginated post cards (status, title, picture) with filters, and a detail view with the cost of each AI step and the metadata | Every LinkedIn post is a card with the right status; a card shows its details and cost; the list loads one page at a time | 4/4 |
| [E45 · Foundations of the new app](backlog/E45-new-app-foundations.md) | 33 | One app in place of the two workspaces: one menu, one kind of post, one set of rules (behind `sections.unifiedApp`) | The new shell and its data are in place; the old app is unchanged | 1/7 |
| [E46 · Sign in and first visit](backlog/E46-sign-in-and-first-visit.md) | 34 | A new visitor signs in and makes a first draft (behind `sections.unifiedApp`) | Sign in, two questions and three ideas work | 0/5 |
| [E47 · Create: share an idea](backlog/E47-create-share-an-idea.md) | 35 | The user gives an idea or sources and picks what to make (behind `sections.unifiedApp`) | Create works | 0/7 |
| [E48 · Plan and story](backlog/E48-plan-and-story.md) | 36 | The user sees a plan and a story and says yes (behind `sections.unifiedApp`) | Plan and Story work | 0/5 |
| [E49 · Write the drafts](backlog/E49-write-the-drafts.md) | 37 | Each ticked kind becomes a draft for each platform (behind `sections.unifiedApp`) | Drafts are written | 0/5 |
| [E50 · Teaching video](backlog/E50-teaching-video.md) | 38 | The approved story becomes a teaching video (behind `sections.unifiedApp`) | Videos are made | 0/6 |
| [E51 · Check the drafts](backlog/E51-check-the-drafts.md) | 39 | Read, change and approve each draft (behind `sections.unifiedApp`) | Drafts are approved | 0/8 |
| [E52 · Connect accounts](backlog/E52-connect-accounts.md) | 40 | YouTube, Instagram, LinkedIn and X connected (behind `sections.unifiedApp`) | Accounts connect | 0/7 |
| [E53 · Time and Done](backlog/E53-time-and-done.md) | 41 | Pick when posts go out (behind `sections.unifiedApp`) | Approved drafts get times | 0/5 |
| [E54 · Posting to the platforms](backlog/E54-posting.md) | 42 | Approved posts go out on time, once (behind `sections.unifiedApp`) | Posts reach the platforms | 0/7 |
| [E55 · Posts](backlog/E55-posts.md) | 43 | Find and fix any post (behind `sections.unifiedApp`) | One place for every post | 0/4 |
| [E56 · Calendar](backlog/E56-calendar.md) | 44 | See the week or month and fill empty days (behind `sections.unifiedApp`) | A calendar that can be changed | 0/5 |
| [E57 · Results](backlog/E57-results.md) | 45 | Numbers from every platform (behind `sections.unifiedApp`) | See what is working | 0/4 |
| [E58 · Settings](backlog/E58-settings.md) | 46 | Seven settings tabs (behind `sections.unifiedApp`) | Pick once | 0/9 |
| [E59 · Billing](backlog/E59-billing.md) | 47 | Billing screen (behind `sections.unifiedApp`); paying waits for decisions | Clear plan and use | 0/5 |
| [E60 · Owner page](backlog/E60-owner.md) | 48 | Models and AI cost, owner only | See the real cost | 0/2 |
| [E61 · Ready for the world](backlog/E61-world.md) | 49 | Languages, phones, safety, old data, switch on | Ready for everyone | 0/7 |
| [E62 · Old features to bring later](backlog/E62-bring-back-later.md) | 50 | The old features chosen for later work in the new app | Recording Studio, 3D gadget, angle, guide, owner tools | 0/5 |

Also: [Appendix: coverage of the reference repo](backlog/appendix-reference-coverage.md)
