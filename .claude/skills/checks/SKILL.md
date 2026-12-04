---
name: checks
description: Run Shorts Agent's checks before finishing any task — type checks, unit tests and the dashboard end-to-end tests — and read their failures correctly. Use before saying a story or fix is done, before committing, and when a check fails.
---

# Run the checks

From the repository root:

```bash
npm run typecheck   # tsc in backend/ and frontend/ (+ frontend/e2e). Must be clean.
npm test            # backend node:test (unit + API) and frontend src/lib helpers
npm run e2e         # when the dashboard or the API changed: Playwright, installed Chrome
```

`npm run e2e` builds the frontend into `frontend/dist-e2e`, serves it with `vite preview` on 4798 (with the real CSP),
and starts the fixture API on 4799 (`backend/test/fixture-server.ts`: temp data, fake jobs, fake Claude). It never
touches `backend/data`, YouTube, Telegram or Claude.

## Reading failures

- **`backlog.test.ts`** — the Done column in `backlog.md` doesn't match the `done` stories in the epic file. Fix the count.
- **`contract.test.ts`** — a type in `backend/src/api/types.ts` no longer fits what the server returns. Fix the contract
  (and the frontend code using it), not the test.
- **`dashboard.test.ts`** — an API route or a security rule (Host, `x-shorts-dashboard`, Origin, CORS, keys local-only).
- **Frontend `tsc`** — usually a contract change the page didn't follow.
- **E2E "Found another Vite preview process"** — a dashboard you started (`npm run dashboard`) is running from the same
  folder; stop it and run again.
- **E2E timeouts on a locator** — an id, label or button name changed; tests rely on them (`frontend/CLAUDE.md` rule 6).
  Change the test only when the behaviour change is intended.
- **E2E state leaks** — tests share one fixture server and run in order (`workers: 1`); a test that changes data puts it
  back or uses its own fixture records.

Report the real output when something fails; don't skip or weaken a test to get green.
