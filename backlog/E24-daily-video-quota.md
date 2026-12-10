# E24 · Daily video quota for the beta (issue #25)

[← Backlog](../backlog.md)

**Phase:** 21 · **Goal:** friends and family test the site with a few videos a day each, which the owner can raise or lower for anyone, while the owner has no limit · **Milestone:** a tester with limit 1 makes one video, is stopped on the second with a clear message, and the owner raises them to 3 from Admin → Users

How it fits (findings, 2026-12-10):
- Every new video is a new run file, started only by the CLI's `run` (Create → Generate, `/api/generate`, `/api/cmd?c=run`) or `autorun` (the scheduled day, `makeVideo`). Edits, retries, layout switches (`relayout`) and re-renders reuse the run, so they never count. There is no Recording Studio yet (issue #16): when it's built, its new video goes through the same check.
- Users are MongoDB documents; the owner is `OWNER_EMAIL`'s user (`c.owner`), never an email written in code. Settings are saved with each user's profile (MongoDB when set), so the quota is kept there (`quota` in the config): the global default, timezone and audit log in the owner's, each user's own limit, unlimited flag and reset time in theirs. Existing users read the defaults (no migration).
- **Atomic enough without a counter:** a user's jobs run one at a time (the line, E17), and the job checks the quota again before it creates its run (`checkDailyLimit` in `cli.ts`), so two requests at once can't both start a video. Usage is counted from the run files (`usedToday`), so a refund is simply a run that doesn't count and nothing can drift.
- Later, a subscription plan's limit replaces the user's own limit in `limitFor()` without a rewrite.

### S24.1 The quota data
Status: done (2026-12-10) · Depends on: S17.4
- [x] `quota.defaultDaily` (global, null = `USER_DAILY_VIDEOS` or 1), `quota.daily` (a user's own, null = the default), `quota.unlimited`, `quota.timezone` (Asia/Kolkata), all saved with the profile; new users start on the default.
- [x] The owner has no limit, by role (`OWNER_EMAIL`'s user), never a hard-coded email.
- [x] The day ends at midnight IST (`dayIn`, `resetsAt`); each new run records `startedAt`, older runs use their first step's time.

### S24.2 Enforced on the server
Status: done (2026-12-10) · Depends on: S24.1
- [x] `/api/generate` refuses with HTTP 429 `{ code: "DAILY_QUOTA_EXCEEDED", error, limit, used, resetsAt }`; the job checks again before it creates its run, also for `run` without `--new` and every scheduled video.
- [x] Refunds: a video that failed before it was made (an AI or server error) doesn't count (`quota.refundFailed`, on); a cancelled one doesn't either; edits, retries and layout switches never start a new run.
- [x] Jobs carry the limit and timezone (`SHORTS_DAILY_VIDEOS`, `SHORTS_QUOTA_TZ`); a change applies from the next request.

### S24.3 Scheduled videos past the quota
Status: done (2026-12-10) · Depends on: S24.2
- [x] A scheduled idea past the quota isn't made: it's marked `skipped` (`error: daily_quota_exceeded`), shown on Create as "Skipped: daily quota used up", and the user is told on Telegram when it's set up: "Your scheduled video "…" was skipped because your daily video quota was reached."
- [x] No automatic retry the next day (no surprise usage); the user plans it again.

### S24.4 What the user sees
Status: done (2026-12-10) · Depends on: S24.2
- [x] When the quota is used up, a warning banner (not red) at the top of every dashboard page, in English and Hindi, with the right singular or plural; Dismiss hides it for the session, but it always shows on Create.
- [x] Create shows "1 of 1 videos left today"; Generate and Let AI pick are disabled with a tooltip when it's used up; a 429 from a race shows the same message as a warning.
- [x] The owner sees no banner or counter.

### S24.5 Admin → Users
Status: done (2026-12-10) · Depends on: S24.1
- [x] `/dashboard/admin` (in the menu for the owner only; `/api/admin/*` answers 403 to anyone else): every user's email, videos today and limit; an own-limit field, Make unlimited, Reset today's usage; the global default.
- [x] Changes apply at once and each is recorded (who, user, what, old → new, when) and shown under Changes.
- [x] The CLI as a backup: `npm run quota -- list`, `npm run quota:set -- --email a@b.c --limit 3|default|unlimited`, `npm run quota -- reset --email …`, `npm run quota -- default 2|none`.

### S24.6 Observability
Status: todo · Depends on: issue #22 (New Relic)
- [ ] `DailyQuotaExceeded` (source: on_demand / scheduled), `QuotaLimitChanged`, and `quotaUsed` / `quotaLimit` on `VideoGenerationStarted`, once New Relic is set up (#22). Until then the audit log and the run logs show it.
- Open: the scheduler page doesn't yet warn ahead of time that a planned day may fall past the quota (the skip and its notice cover it).
