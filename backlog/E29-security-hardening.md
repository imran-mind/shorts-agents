# E29 · Security hardening for the public launch (issue #24)

[← Backlog](../backlog.md)

**Phase:** 26 · **Goal:** no Critical or High finding open at launch, defence in depth, and automated checks that stop regressions · **Milestone:** `docs/security/audit-report.md` lists no open Critical/High finding, and the CI `security` job plus the cross-user tests pass on every pull request

The audit, every finding with its severity and status, and the owner's manual actions are in `docs/security/audit-report.md`.

### S29.1 Audit report
Status: done (2026-12-10)
- [x] System map, endpoints with their auth, what's already done well, findings SEC-01…14 with severity, fix and status, dependency and secret scans, and the owner's manual actions.

### S29.2 Phase 1: Critical and High
Status: done (2026-12-10) · Depends on: S29.1
- [x] SEC-01: the per-visitor sign-in limit uses the local proxy's X-Forwarded-For (`clientIp`); Cloudflare's header only with `TRUST_CF_CONNECTING_IP=1`; tested with two addresses and a spoofed header.
- [x] SEC-02: Remotion 4.0.549 (its `ws` advisory); `npm audit` clean in both lockfiles.

### S29.3 Rate limits, headers, errors
Status: done (2026-12-10) · Depends on: S29.2
- [x] SEC-03: per-address limits on every request, writes and sign-in (`lib/ratelimit.ts`), 429 with Retry-After.
- [x] SEC-04: security headers on every API answer and site-wide in Caddy (HSTS, Permissions-Policy with the microphone for this site only, COOP, no Server header).
- [x] SEC-05: production 500s show no paths or stacks.

### S29.4 Security log
Status: done (2026-12-10)
- [x] SEC-06: `lib/seclog.ts`: sign-in requests, successes and failures, refusals, rate limits and server errors as JSON lines; emails masked, never a code, token or key.

### S29.5 CI and regression tests
Status: done (2026-12-10)
- [x] SEC-07: the `security` job (secret scan of the files and every commit, `npm audit --audit-level=high` ×2); the Caddyfile validated in the built image; IDOR, mass assignment, CSRF, header and sign-in limit tests in `npm test`; `SECURITY.md` with the incident checklist.

### S29.6 Delete my account
Status: todo
- [ ] SEC-08: Profile → Delete my account (asks twice): MongoDB user, profile, sessions and sealed keys; the data folder; bucket files; provider voice clones; then signed out.

### S29.7 Site-wide spend circuit breaker
Status: todo (built; waits for the owner)
- [x] SEC-09: a global daily USD cap across all users on the site's keys; new videos wait and the owner is told when it's reached.
- Built 2026-12-28: `AI_DAY_STOP_USD` (UTC day). New videos are refused with a clear message, scheduled ideas are kept, AI calls stop, `OWNER_EMAIL` gets one email. Counts AI text calls only, not voice or pictures.
- Owner: set `AI_DAY_STOP_USD` in `deploy/prod.env`.

### S29.8 Owner actions
Status: todo
- [ ] The manual actions in the audit report (MongoDB network and backups, Gmail 2-step, provider spend limits, IAM, GitHub secret scanning and branch protection, a security contact, legal review); SEC-10 moderation: decide.
