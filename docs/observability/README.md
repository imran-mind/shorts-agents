# Observability with New Relic (#22)

## What's built

- **Custom events** from the backend through one typed `trackEvent()` (`backend/src/lib/events.ts`), posted in batches to New Relic's Event API with `fetch`, with no agent or package. That covers the pipeline (every stage, the outcome, the cost breakdown), every AI call (provider, model, latency, cost, ok, fallback; never prompts or outputs) and the business moments (sign-ups, sign-ins, videos, approvals, publishing, voice clones, quota hits). The catalog is in `events.md`.
- **Dashboards as code:** `deploy/newrelic/dashboard.json` has three pages (Video pipeline, AI providers and cost, Business and product) and 23 NRQL widgets.
- **Alerts:** the conditions, with thresholds and runbook lines, are in `alerts.md`.
- **Security events** (#24) are already JSON lines on stderr (`"security":` …), ready for log forwarding.

Everything is **off** until the keys are set, so local development sends nothing.

## Turn it on (owner)

1. Create a New Relic account (the free tier is enough for the beta) and note the account id.
2. Create a key that may send events: the **license key** (Ingest – License) works for the Event API; an Insert key also works.
3. On the VM, in `/opt/shorts/.env` (never in the repository):
   ```
   NEW_RELIC_ACCOUNT_ID=1234567
   NEW_RELIC_LICENSE_KEY=…
   NEW_RELIC_ENV=prod
   # EU accounts only:
   # NEW_RELIC_EVENTS_URL=https://insights-collector.eu01.nr-data.net/v1/accounts/1234567/events
   ```
   Then redeploy. The API prints "New Relic: events on" at start, and jobs send their events as they finish.
4. Import the dashboard: Dashboards → Import dashboard → paste `deploy/newrelic/dashboard.json`, after replacing every `"accountIds": [0]` with your account id.
5. Create the alerts in `alerts.md`.

**To verify against New Relic's current docs.** docs.newrelic.com couldn't be reached from the build machine, so these details come from the issue and general knowledge, not the docs:
- the Event API URL (`https://insights-collector.newrelic.com/v1/accounts/<id>/events`, EU `…eu01.nr-data.net…`);
- the `Api-Key` header, and whether it takes a license key or an Insert key;
- the limits: payload under 1 MB, 255 attributes per event, 4 KB strings;
- the dashboard import format (`rawConfiguration.nrqlQueries`).

`NEW_RELIC_EVENTS_URL` overrides the URL without a code change.

## Finding one video

Every event of a video carries its `runId` (the run file's id, also in `/dashboard/runs?run=<runId>`):

```sql
SELECT * FROM VideoGenerationStarted, VideoStageCompleted, VideoGenerationFailed, VideoGenerationCompleted, VideoCostRecorded
WHERE runId = '2026-12-10-2' SINCE 7 days ago
```

`LlmCall` events don't carry the run id yet. They come from the same job process, so filter by `userId` and the time window.

## Not built (needs the owner)

| Piece | Why it waits | What it needs |
|---|---|---|
| APM agent (`newrelic` npm package) for the API and jobs: transactions, errors with traces, MongoDB segments, external calls, distributed tracing | A new library, so the owner must approve it (`tech-stack.md`). The agent also has to load before the app (`node -r newrelic` / `--import`), which needs testing with `tsx`. | Approval; `NEW_RELIC_APP_NAME=gosocial-api-prod` / `gosocial-worker-prod`; check that the current agent supports Node 22 and ESM in its docs |
| Browser agent (Core Web Vitals, JS errors, SPA routes, mobile vs desktop) | A script snippet from New Relic's UI; the site's CSP (`script-src 'self'`) must allow it (self-host the loader, or add New Relic's hosts to `script-src` and `connect-src`) | Approval of the CSP change; session replay **off** (it would record the voice and key forms) |
| Logs in context | Log forwarding comes with the APM agent, or with the infrastructure agent on the VM | The agent; the app already writes JSON security lines |
| Infrastructure (VM CPU and memory, Docker) and MongoDB (Atlas integration) | Installed on the VM and in Atlas, not in code | The infrastructure agent on the VM; the Atlas integration |
| Deployment markers | NerdGraph change tracking from the Deploy workflow | A User API key as a GitHub secret, and the mutation checked against the docs |
| OpenTelemetry spans per stage | The stage events above give durations and costs per stage without a tracing library | Only if the APM agent isn't wanted |

## Privacy and cost

- **What's sent:** internal user ids, run ids, episode ids, step names, durations, costs, provider and model names, layout, language and template ids, booleans and counts.
- **What's never sent:** emails, names, prompts, scripts, titles, topics, angles, keys, IPs (the security log on stderr keeps IPs for abuse, and isn't forwarded by this code).
- **Volume:** about 25 events per video (one per stage plus about 10 AI calls) plus a few per sign-in, each under 1 KB. Even at 1,000 videos a month that is about 25 MB, far inside the free tier's ingest.
- **Environments:** `env` on every event; set `NEW_RELIC_ENV=staging` on a staging VM. Local development is off unless you set the keys.
