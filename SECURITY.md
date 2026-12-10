# Security

## Reporting a vulnerability

Email **TODO(owner): security contact address** with "Security" in the subject. Include what you found, how to reproduce it and what it affects. Please don't test against other people's accounts or data, don't run load or denial-of-service tests, and give us reasonable time to fix the issue before you share it. We reply within 3 working days.

## What we do

The audit and the status of each finding are in `docs/security/audit-report.md`. In short:
- sign-in with single-use email codes, hashed and rate-limited, and HttpOnly SameSite=Strict session cookies;
- every user's data is separated on the server;
- provider keys are sealed with AES-256-GCM;
- voice recordings are never stored;
- security headers and rate limits are on every answer;
- CI runs a secret scan and a dependency audit.

## If something goes wrong (incident checklist)

1. **Contain.** Stop the app if needed (`docker compose stop api tick` on the VM), or turn off sign-ups (`AUTH_NEW_USERS_PER_DAY=0`).
2. **Rotate.** Rotate every key that may be exposed:
   - Anthropic, OpenAI, Gemini, Google TTS, Fish Audio and Sarvam keys;
   - the YouTube OAuth client secret;
   - the Telegram bot token;
   - the Gmail app password;
   - the MongoDB password.

   Change `SECRETS_KEY` only together with re-sealing saved keys.
3. **Revoke sessions.** Delete the `sessions` collection in MongoDB; everyone signs in again.
4. **Investigate.** Read the security log lines (`"security":` in `docker compose logs api`), the admin audit, and the provider dashboards' usage.
5. **Notify.** Tell affected users what happened, what data was involved and what they should do (for example, revoke Connect YouTube from their Google account). Check legal deadlines (DPDP Act, GDPR) with your adviser.
6. **Fix and record.** Fix the cause, add a test that proves it's closed, and add the finding to the audit report.
