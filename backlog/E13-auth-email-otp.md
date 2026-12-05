# E13 · Login with an email code (OTP)

[← Backlog](../backlog.md)

**Phase:** 10 · **Goal:** a free login for the dashboard: type your email, get a 6-digit code by email, type it; users, codes and sessions live in MongoDB · **Milestone:** With MongoDB and Gmail SMTP set, the dashboard and every API route need a signed-in session; without them everything works as before

Owner decisions (2026-12-05):
- **Email codes go out through Gmail SMTP** (the owner's Gmail plus a Google app password: free, about 500 emails a day). The SMTP client is a small one on `node:tls`, with no new library.
- **Anyone can sign up.** The first verified code creates the user. An optional `AUTH_ALLOWED_EMAILS` (comma-separated, empty by default) can limit who gets in.
- **Login protects the whole dashboard and every API route** except the login routes themselves.
- **Login is off when MongoDB isn't connected or SMTP isn't set.** Local use and tests then work as before, and the dashboard prints why login is off.

Rules every later change must keep:
- Codes and session tokens are never stored, logged or returned in plain text. Only salted or plain SHA-256 hashes go in the database.
- Every new API route goes behind the session check unless it is part of the login flow.
- The existing Host, Origin and `x-shorts-dashboard` checks still apply.
- Cloudflare Access in front of the tunnel is still recommended.

### S13.1 Mail sender (Gmail SMTP, no library)
Status: done (2026-12-05) · Depends on: S12.1
- [x] `src/lib/mail.ts`:
  - `sendMail({to, subject, text})` speaks SMTP over implicit TLS to `SMTP_HOST:SMTP_PORT` (default `smtp.gmail.com:465`): EHLO, `AUTH PLAIN` with `SMTP_USER`/`SMTP_PASS`, MAIL FROM, RCPT TO, DATA with dot-stuffing, QUIT.
  - It has a timeout and clear errors that never contain the password.
- [x] `mailSettings(env)` returns null when `SMTP_USER` or `SMTP_PASS` is missing. CR/LF in the address or subject is refused, and the address is validated.
- [x] `cli mail-test <to>` sends a test email so the owner can check the app password.
- [x] `.env.example` gets `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_HOST`, `SMTP_PORT` and `AUTH_ALLOWED_EMAILS`, with a note on how to make a Gmail app password.
- [x] Tests against a fake SMTP server cover the full conversation, a refused password, dot-stuffing and header injection.

### S13.2 Auth data in MongoDB
Status: done (2026-12-05) · Depends on: S13.1
- [x] `src/lib/auth.ts`: an `AuthStore` interface with an in-memory version (for tests and the e2e fixture). The MongoDB version lives in `src/lib/db.ts`, which stays the only file that imports `mongodb`.
- [x] Collections:
  - `auth_users {email (unique, lower-case), createdAt, lastLoginAt}`
  - `auth_codes {email, codeHash, salt, sentAt, expiresAt (TTL index), attempts}`
  - `auth_sessions {tokenHash (unique), email, createdAt, expiresAt (TTL index), userAgent}`
- [x] Codes:
  - 6 digits from `crypto.randomInt`, valid for 10 minutes. Only a salted SHA-256 is stored.
  - 5 wrong tries burn the code. A new code replaces the old one.
  - Resend after 60 s; at most 5 codes per email per hour.
- [x] Sessions: 32 random bytes, valid for 30 days. Only their SHA-256 is stored. Logout deletes the session.
- [x] Tests:
  - Expiry, wrong tries, cooldown, the hourly cap and the session round trip, with a fake clock.
  - The MongoDB version is tested when `MONGODB_TEST_URI` is set.

### S13.3 Auth API and the session check
Status: done (2026-12-05) · Depends on: S13.2
- [x] `GET /api/auth/me` returns `{enabled, email?}` and is always open.
- [x] `POST /api/auth/request {email}` sends a code.
  - It answers the same way for a refused email, so it doesn't reveal who is allowed.
  - Errors: 429 for the cooldown, the hourly cap or the per-IP limit (10 requests per 10 minutes); 400 for a bad email.
- [x] `POST /api/auth/verify {email, code}` creates the user on first login and sets the cookie `shorts_session`: `HttpOnly; SameSite=Strict; Path=/; Max-Age=30 days`, plus `Secure` over https. A wrong or expired code gets 401.
- [x] `POST /api/auth/logout` deletes the session and clears the cookie.
- [x] When login is on, every other `/api/*` route and `/media` answer 401 `{error:"login required"}` without a valid session. The existing Host, Origin and header checks still apply.
- [x] The contract types live in `src/api/types.ts`. `npm run dashboard` prints `Login: on` or `Login: off (why)`.
- [x] Tests:
  - Login off: everything works as before. Login on: 401 without a session.
  - The full request → verify → state flow.
  - Wrong code, burned code, 429, logout, allowlist, and the cookie flags.

### S13.4 Login page
Status: done (2026-12-05) · Depends on: S13.3
- [x] When login is on and nobody is signed in, the app shows a login page instead of the dashboard. State polling starts only after login.
- [x] Step 1 takes the email and has **Send code**.
- [x] Step 2 takes the 6-digit code (`one-time-code`) and has **Verify**, a **Resend** countdown, **Use another email**, and errors shown inline.
- [x] Any 401 from the API returns to the login page.
- [x] The sidebar shows the signed-in email and a **Log out** button, only when login is on.
- [x] Pure helpers (email check, code clean-up, countdown text) live in `src/lib/auth.ts`, with tests.

### S13.5 End-to-end tests
Status: done (2026-12-05) · Depends on: S13.4
- [x] The fixture server turns on in-memory login with a fake mailer when `E2E_AUTH=1`. The e2e setup signs in before each test, so the existing tests keep working.
- [x] A new e2e test walks the login journey:
  - A signed-out visit shows the login page.
  - A wrong code shows an error.
  - The right code opens the dashboard.
  - A reload stays signed in.
  - **Log out** returns to the login page.

### S13.6 Docs
Status: done (2026-12-05) · Depends on: S13.3
- [x] Update `tech-stack.md` (email over `node:tls`, and the env shape) and `architecture.md` (security and routes).
- [x] Update the README (Gmail app password setup, and how login works) and the CLAUDE.md files (auth rules).
- [x] **Owner check**: a real code arrives in Gmail, you can sign in and log out, and MongoDB holds only hashes.
