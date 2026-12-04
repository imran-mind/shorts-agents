# E7 · Feedback loop

[← Backlog](../backlog.md)

**Phase:** 6 · **Goal:** Stats, verdicts, remix, lessons, replies · **Milestone:** Flop → lesson → next script obeys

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
