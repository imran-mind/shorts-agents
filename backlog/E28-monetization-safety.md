# E28 · Monetization-safe, original content (issue #26)

[← Backlog](../backlog.md)

**Phase:** 25 · **Goal:** every video is something YouTube's Partner Program is meant for: original, valuable, honest about its AI and careful with sensitive topics, with the creator's own input in it · **Milestone:** a copy of an earlier video is flagged High risk with a fix, and a creator edits and approves a script before its video is made

Guidance only: YouTube reviews channels and decides monetization. Nothing here promises it; the dashboard says so wherever it shows a verdict, and links YouTube's own pages (Partner Program, altered or synthetic content, Community Guidelines). Those pages could not be fetched from the build machine (its network blocks support.google.com), so the guide's wording follows the issue and should be checked against them by the owner.

### S28.1 Similarity to the creator's own videos
Status: done (2026-12-10)
- [x] `lib/safety.ts` compares a script with the creator's last 20 videos: word 3-gram overlap (no new library, no embedding cost), the same opening, the same title pattern; repeats of hook type, music track or scene style are named.
- [x] The script step rewrites once when the draft scores ≥ 60 (fresh opening, examples, wording and structure, same topic); ≥ 80 is High risk.
- [x] Music avoids the last 20 tracks (was 3).

### S28.2 The Monetization Safety step
Status: done (2026-12-10) · Depends on: S28.1
- [x] A `safety` step after the fact check: the similarity, one cheap classifier call (`prompts/safety.md`: sensitive topic, personal advice, distressing, clickbait), the AI the video uses and the disclosure decision; saved as `run.safety` with a verdict (Safe / Review / High risk), each factor's reason and a fix.
- [x] Never blocks a video: the creator decides.

### S28.3 The creator's angle and script review
Status: done (2026-12-10) · Depends on: S28.2
- [x] Create → "Your angle" (≤ 600 characters, `run --angle`): the script is built around it.
- [x] Video settings → "Review the script" (`review.script`, on by default): a video started from Create or the CLI stops after the safety step (`review`) and waits; scheduled videos go on. **Removed by S39.2 (issue #92, 2026-12-19):** no video stops for its script now; the creator approves the finished video.
- [x] Video generation → the script step: edit any line, then Approve (`POST /api/review?run=`); changed lines are fact-checked and safety-checked again; an unchanged script is rescored in code. Your videos shows it as "Waiting for your script review" with Review script.

### S28.4 Disclosure and disclaimers
Status: done (2026-12-10) · Depends on: S28.2
- [x] Disclosure is decided per video, with reasons (any AI voice, a cloned one included, or realistic AI visuals → on), and goes to the upload (`containsSyntheticMedia`) and the upload pack line.
- [x] A video on a money, health, legal or other sensitive topic gets "For information only, not professional advice." in its description.

### S28.5 Safety on the dashboard
Status: done (2026-12-10) · Depends on: S28.2
- [x] Each draft card and video row shows the verdict; the card's checklist lists every factor with ✅ / ⚠️ / ⛔ and its fix, the disclosure, and "Guidance only: YouTube decides monetization".

### S28.6 Channel health
Status: done (2026-12-10) · Depends on: S28.2
- [x] Analytics → Channel health (`GET /api/health`): videos a day, average similarity, share with the creator's own input, share High risk, warnings and the most common issues over 30 days.
- [x] Create → scheduled mode warns at 3+ videos a day: "Posting many similar videos daily can risk monetization. Consider fewer, more varied videos."

### S28.7 Monetization guide
Status: done (2026-12-10)
- [x] `/dashboard/guide` in English and Hindi: make it yours, avoid repetitive content, be honest, sensitive topics; links to YouTube's own pages; no promises.
- [x] The template gallery shows an extra-care tip on finance, health, real estate, news and true crime.

### S28.8 Regenerate with a different angle
Status: todo · Depends on: S28.5
- [ ] A High risk card offers "Regenerate with my angle" (a new run with the same topic and the angle typed there) and "Skip".

### S28.9 Owner checks
Status: todo
- [ ] The owner reads the guide against YouTube's current pages and adjusts the wording; tries one review on a real video.
