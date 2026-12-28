# Security audit: Let's Go Social / Shorts Agent (issue #24)

Audited 2026-12-10 on `main` at ac579b1 (after E27), branch `security/hardening-audit`. The audit read the code, ran scans and ran attack tests against **local test servers only**, never production.

## Secrets found in code or history: none

- `scripts/secret-scan.mjs` scans every tracked file and every line ever added in every commit (`--history`). It looks for Google API and OAuth keys, Anthropic, OpenAI, GitHub, Telegram and Slack tokens, private keys, and MongoDB URIs with passwords. It found **no real secret**; every match is a labelled test fake.
- No `.env`, key, token or credential file was ever committed (`git log --diff-filter=A`). `backend/.env`, `backend/data/` and media are git-ignored.
- **Nothing needs rotating because of the repository.** If a key was ever pasted into a chat, an issue or a screenshot, rotate that one.

## System map

| Piece | Where | Reachable from the internet |
|---|---|---|
| Caddy (HTTPS, Let's Encrypt, static files, reverse proxy) | VM, host network, :80/:443 | **yes: the only entry point** |
| API (`node:http`, `cli.ts dashboard`) | VM, 127.0.0.1:4788 | only through Caddy (`/api/*`, `/media`) |
| Tick job (every 30 min) and video jobs (`claude -p`, Remotion, Kokoro) | VM, child processes | no |
| MongoDB (users, sessions, codes, profiles, sealed keys) | `MONGODB_URI` (Atlas or self-hosted) | depends on its network rules (see manual actions) |
| Cloud Storage (videos, deleted 1 day after done) | `BLOB_BUCKET` | private; served through `/media` after the owner check |
| Providers | Anthropic, OpenAI, Gemini, YouTube Data/Analytics, Google TTS, Fish Audio, Sarvam, Telegram, Gmail SMTP | outbound only |

**Endpoints.** All are under `/api` and need a session when login is on, except the four marked *public*. Every write also needs the `x-shorts-dashboard: 1` header and an allowed Origin.
- *public:* `GET /api/auth/me`, `POST /api/auth/request`, `POST /api/auth/verify`, `GET /api/youtube/callback` (checked by its one-time `state`).
- `POST /api/auth/logout`.
- Session, scoped to the user's own data:
  - **Reads:** `GET /api/state`, `/api/drafts`, `/api/videos`, `/api/templates`, `/api/log`, `/api/config/public`, `/media`.
  - **Writes:** `POST /api/generate`, `/api/retry`, `/api/approve`, `/api/reject`, `/api/relayout`, `/api/reply`, `/api/ideas`, `/api/schedule`, `/api/settings`, `/api/profile`, `/api/connections/keys`, `/api/queue/cancel`, `/api/cmd`, `/api/voice/clone`, `/api/voice/preview`, `/api/voice/remove`.
  - **YouTube connection:** `GET /api/youtube/connect`, `POST /api/youtube/disconnect`.
  - E28 (issue #26): `POST /api/review`, `GET /api/health`.
- **Owner only (403 for anyone else):** `POST /api/secret`, `/api/cmd?c=login`, `/api/admin/*`.

## Already done well (keep it this way)

- **Login:** a 6-digit email code, salted and SHA-256 hashed, single-use, valid 10 minutes, burned after 5 wrong tries. Limits of 5 codes per email per hour plus daily caps. The same answer whether or not an email is allowed (no enumeration). There are no passwords to leak.
- **Sessions:** a random 32-byte token in an `HttpOnly; SameSite=Strict; Secure` cookie, stored only as a hash. Deleted on logout, expires after 30 days. Never in localStorage or URLs.
- **CSRF:** every write needs a custom header that a cross-site form can't send, plus an Origin check; the cookie is SameSite=Strict. The Host check stops DNS rebinding.
- **CORS:** an explicit allow-list (`DASHBOARD_ORIGINS`), never `*`.
- **IDOR:** each user has their own store and data folder, and every id is looked up inside the caller's store. `/media` serves only the caller's own files with a fixed type list (no HTML or SVG). Admin routes are checked on the server. Now covered by a cross-user test (below).
- **Injection:**
  - MongoDB queries take only typed strings (email, token hash, user id). Inputs are validated with Zod, or by hand with type checks.
  - Jobs start with argument arrays (`spawn`, never a shell).
  - Run and episode ids are pattern-checked; user ids can't escape the data folder.
  - React renders text only (no `dangerouslySetInnerHTML`), and data links go through `safeUrl()` (https only).
- **AI:**
  - Every model output is validated with a schema.
  - Agentic calls get path-scoped tools and only that episode's files, and never `bypassPermissions`.
  - Jobs get `claudeEnv()` only, never `SECRETS_KEY`, `MONGODB_URI` or `SMTP_*`.
  - There's a daily video quota per user (E24), the shared server's line (E17) and `limits.dailyUsd`.
- **Keys at rest:** each user's provider keys and YouTube token are sealed with AES-256-GCM (`SECRETS_KEY`). Voice recordings are kept in memory only and never written. Only a clone id is kept, and consent is recorded with a timestamp.
- **Container:** the app runs as the non-root `node` user, and secrets come only from the env file at run time.

## Findings

Severity follows OWASP-style likelihood × impact. Status is current as of this branch.

| ID | Title | Area | Severity | Affected | Exploit (brief) | Fix | Effort | Status |
|---|---|---|---|---|---|---|---|---|
| SEC-01 | One shared sign-in limit for every visitor | Auth / DoS | **High** | `api/server.ts` `clientIp`, `lib/auth.ts` per-IP limit | Behind Caddy every request comes from 127.0.0.1, so the "10 codes per 10 minutes per IP" limit is shared by the whole internet: anyone can lock everyone out of sign-in with a loop. A spoofed `cf-connecting-ip` header also chose its own bucket. | Take the client address from the local proxy's `X-Forwarded-For` (the entry Caddy adds; it drops client-sent ones). Trust Cloudflare's header only with `TRUST_CF_CONNECTING_IP=1`. Tested. | S | **Fixed** |
| SEC-02 | Remotion's `ws` (GHSA-37g9-w4hg-h9qr, memory exhaustion) | Dependencies | High (advisory) → Low (real) | `backend/video` | Only Remotion's local socket to its own Chrome uses `ws`; nothing exposes it. | Patch bump of the same packages, 4.0.548 → 4.0.549; `npm audit` is clean in both lockfiles. | S | **Fixed** |
| SEC-03 | No general rate limit on the API | API / cost abuse | Medium | `api/server.ts` | A script could hammer writes (ideas, settings, previews) or reads without limit. Video generation itself was already capped by the quota. | Per-address sliding windows: 1,200 requests/min, 120 writes/min, 30 sign-in requests per 10 min; 429 with `Retry-After`, logged. | S | **Fixed** |
| SEC-04 | API answers had no security headers | Headers | Medium | `/api/*`, `/media` | A JSON or media answer could be framed or MIME-sniffed. | Every API answer now sends `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Cross-Origin-Resource-Policy` and `CSP: default-src 'none'; sandbox`. Caddy now sends HSTS (includeSubDomains), nosniff, Referrer-Policy, Permissions-Policy (microphone only for this site; no camera, location or payments) and COOP on every answer, plus `X-Frame-Options` and `object-src 'none'` on pages, and drops the `Server` header. | S | **Fixed** |
| SEC-05 | Internal error text reached clients | Errors | Medium | `json()` in `api/server.ts` | A 500 answer showed `e.message`, which can contain file paths. | In production a 500 answer keeps its first line with paths replaced by `[path]`; the full text goes to the security log. | S | **Fixed** |
| SEC-06 | No security event log | Monitoring | Medium | API | Failed logins, refusals and rate limits left no trace. | `lib/seclog.ts`: one JSON line on stderr per sign-in code, success, failure, refusal (403), rate limit and server error. Emails are masked; never a code, token or key. New Relic alerts come with #22. | S | **Fixed** (alerts pending #22) |
| SEC-07 | No automated security checks in CI | CI | Medium | `.github/workflows/ci.yml` | A committed key or a vulnerable package would merge unnoticed. | New `security` job: secret scan of the files and every commit, and `npm audit --audit-level=high` for both lockfiles. The image job validates the Caddyfile in the built web image, so a broken config can't deploy. Cross-user (IDOR), rate-limit, CSRF and header tests in `npm test`. | S | **Fixed** (CodeQL/Semgrep pending owner) |
| SEC-08 | No way to delete an account and its data | Privacy | Medium | — | A user can remove their voice clone and YouTube connection but not their account, runs, videos and saved keys. | Planned "Delete my account": MongoDB records, data folder, bucket files, provider voice clones, sessions. | M | Pending (E29 S29.6) |
| SEC-09 | No site-wide spend circuit breaker | AI cost | Medium | `pipeline.ts`, `lib/quota.ts` | Per-user quotas and `limits.dailyUsd` exist, but nothing stops the whole site after an unusual day across many users on platform keys. | A global daily USD cap across all users that pauses new videos and alerts the owner. Until then, set provider spend limits in each provider's console (manual action 3). | M | Pending (E29 S29.7) |
| SEC-10 | No moderation of prompts and scripts | AI misuse | Medium | Create prompt, scripts | Someone could ask for prohibited content; the providers' own filters are the only check today. | A cheap classifier pass on the prompt (refuse clearly prohibited requests). E28's safety step already classifies scripts for distressing and sensitive content. | M | Pending (owner decision) |
| SEC-11 | Prompt injection through research content | AI | Low | research, factcheck | YouTube titles and web pages enter prompts. Outputs are schema-checked, and text steps have no tools that can act, so the worst case is a bad script, which the fact check and the creator's review catch. | Keep untrusted text in clearly fenced blocks; never give text steps write tools. | S | Accepted (mitigated) |
| SEC-12 | No MFA for the owner | Auth | Low | login | Sign-in is an email code (possession of the mailbox); a compromised Gmail means a compromised owner. | Protect the owner's Gmail with 2-step verification (manual action 2); TOTP for the owner later. | M | Accepted (manual action) |
| SEC-13 | Large final image with build tools | Container | Low | `Dockerfile` | `node:22-bookworm` carries compilers that an attacker inside the container could use. | A slimmer runtime stage once Remotion's and Kokoro's native needs are pinned; an image scan in CI. | M | Accepted for launch |
| SEC-14 | The site's CSP allows inline styles | Headers | Low | Caddyfile | `style-src 'unsafe-inline'` (React style attributes) weakens CSS-injection defence; scripts are `'self'` only. | Move inline styles to classes over time. | M | Accepted |
| SEC-15 | Download links could leak to another user | IDOR | Medium | `/api/download/*` (E34, #46) | A file link copied into another account, or a run id named directly, could fetch someone else's video. | Links are HMAC-signed with a per-start key, expire in 10 minutes and name the user they were made for; the file route also needs that user's session and reads the run from their own store (two-user test in `test/users.test.ts`); 30 links per user per 10 minutes. | S | Fixed |
| SEC-16 | New app: no per-user cap on AI calls, uploads or sends | Cost / abuse | Medium | `/api/app/*`, `lib/poster.ts` (#264) | Unlimited plan, chat and re-write calls, file uploads, or posts to a platform from one account. | 200 AI calls and 50 uploads per user in 24 hours (in memory), 25 sends per platform (from the posts). | S | Fixed |

New app review (#264, 2026-12-28): links (public addresses only, checked on each redirect), uploads (size and first-byte checks), platform access (sealed tokens; owner's stop switch), AI input (sources fenced as information; outputs schema-checked), cross-user ids (`test/safety-load.test.ts`). Payment: not built yet, so not reviewed. The stop switch covers the new app's sender only, not the old Shorts and Instagram publishing.

**Open Critical or High: none.**

## Dependency and secret scans

- `npm audit` (root workspace: backend + frontend): 0 vulnerabilities.
- `npm audit` (`backend/video`): 6 high, all from `ws` through Remotion. Fixed by Remotion 4.0.549; now 0.
- Secret scan (tracked files + full history): no secrets.

## Fix plan

- **Phase 1 (Critical/High):** SEC-01, SEC-02. Done on this branch.
- **Phase 2 (Medium):** SEC-03 to SEC-07 are done on this branch. SEC-08 and SEC-09 are next stories. SEC-10 waits for the owner's decision.
- **Phase 3 (Low + docs):** `SECURITY.md` is done. SEC-11 to SEC-14 are accepted with the notes above. New Relic alerts come with #22.

## Manual actions for the owner

1. **MongoDB:** authentication and TLS on, a strong password used only in production, and network access limited to the VM's address (no `0.0.0.0/0`). Use a database user with read/write on this one database only. Turn on backups and try one restore.
2. **The owner's Gmail** (it receives the owner's login codes and sends everyone's): 2-step verification on; the SMTP app password is used only in `deploy/prod.env`.
3. **Provider spend limits:** set a monthly budget and hard limit in the Anthropic, OpenAI, Google Cloud (TTS, Gemini) and Fish Audio/Sarvam consoles, sized for the beta. This is the circuit breaker until SEC-09.
4. **Google Cloud:**
   - The VM's service account needs only Artifact Registry read, Storage object admin on `BLOB_BUCKET`, and log writing. No Owner or Editor role, and no JSON key files; the deploy uses Workload Identity if possible.
   - The bucket uses uniform bucket-level access and is never public.
   - The firewall allows only 80/443 (and SSH from IAP).
   - Consider Cloud Armor if the site moves behind a load balancer.
5. **Secrets:** keep `SECRETS_KEY` only in `deploy/prod.env` on the VM, or in Secret Manager. Changing it makes saved user keys unreadable, so rotate it only with a re-seal.
6. **GitHub:** turn on secret scanning and push protection, Dependabot alerts, and branch protection on `main` requiring the CI checks (including the new `security` job). CodeQL default setup is one click under Settings → Code security; it's recommended, but it is a new tool, so it's your call.
7. **A security contact:** put an address you read in `SECURITY.md` (the `TODO(owner)`), and on the privacy page.
8. **Legal review:** the privacy policy and terms now cover voice cloning with consent, AI processing and providers (E17/E18). Have them reviewed against India's DPDP Act 2023 and, if you serve the EU, the GDPR. This report gives no legal conclusions.

## Incident checklist

See `SECURITY.md` → "If something goes wrong".
