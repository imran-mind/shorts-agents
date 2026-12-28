# Alerts (#22): starting thresholds

Create these as NRQL alert conditions (Alerts → Alert conditions → New → NRQL) in one policy, "Let's Go Social prod". Send them to the owner's email (and later Slack). The thresholds are starting points for the beta: tune them after two weeks of data. Each condition's description carries the runbook line below and a link to the dashboard (`deploy/newrelic/dashboard.json`).

| Alert | NRQL | Threshold | Runbook |
|---|---|---|---|
| Video success rate low | `SELECT filter(count(*), WHERE eventType() = 'VideoGenerationCompleted') * 100 / filter(count(*), WHERE eventType() = 'VideoGenerationStarted') FROM VideoGenerationStarted, VideoGenerationCompleted WHERE env = 'prod'` | below 70 for 30 minutes (window 30 min) | Open Video pipeline → Failures by stage; read that run's log in the dashboard (`/dashboard/runs?run=<runId>`). |
| A stage failing a lot | `SELECT count(*) FROM VideoGenerationFailed WHERE env = 'prod' FACET stage` | above 3 in 15 minutes | The stage's `error` attribute says why; a provider outage shows in LlmCall errors too. |
| AI provider errors | `SELECT percentage(count(*), WHERE ok = false) FROM LlmCall WHERE env = 'prod' FACET provider` | above 20% for 10 minutes | Check the provider's status page; the fallback chain (`ai.writer.fallback`) keeps text steps going. |
| Fallback spike | `SELECT percentage(count(*), WHERE fallback = true) FROM LlmCall WHERE env = 'prod'` | above 25% for 30 minutes | The chosen writer is failing; check its key and quota. |
| AI spend per hour | `SELECT sum(costUsd) FROM LlmCall WHERE env = 'prod'` | above $5 in 1 hour (set to your budget) | Look at Most expensive videos and Cost per user; pause sign-ups (`AUTH_NEW_USERS_PER_DAY=0`) if it's abuse. |
| Cost per video | `SELECT max(totalUsd) FROM VideoCostRecorded WHERE env = 'prod'` | above $2 | A loop or a long video: check that run's cost by step on its draft card. |
| Videos stuck | `SELECT count(*) FROM VideoGenerationStarted WHERE env = 'prod'` vs completed+failed | use "loss of signal": no `VideoStageCompleted` for 2 hours while `VideoGenerationStarted` arrived | A job may be hung: `docker compose logs api` on the VM; restart `api`. |
| Silent failure | `SELECT count(*) FROM VideoGenerationCompleted WHERE env = 'prod'` | loss of signal for 24 hours | Nothing made in a day: check the tick container and sign-in emails. |
| No sign-ins | `SELECT count(*) FROM LoginSucceeded WHERE env = 'prod'` | loss of signal for 48 hours | Login emails may be failing (SMTP): `npx tsx src/cli.ts mail-test <you>`. |
| Posts failing (E61) | `SELECT count(*) FROM PostFailed WHERE env = 'prod' FACET platform` | above 5 in 15 minutes | If one platform, stop it on the Owner page; then check the failed posts' reasons. |
| Slow jobs (E61) | `SELECT percentile(durationMs, 95) FROM AppJobFinished WHERE env = 'prod' FACET job` | above 180000 (3 min) for 15 minutes | Check the AI provider's status and `LlmCall` errors. |
| One user's AI cost (E61) | `SELECT sum(costUsd) FROM LlmCall WHERE env = 'prod' FACET userId` | above $3 in 1 day | Look for abuse; lower `APP_AI_PER_DAY`. |
| Users at the AI limit (E61) | `SELECT uniqueCount(userId) FROM AiLimitReached WHERE env = 'prod'` | above 3 in 1 day | Abuse, a loop in the app, or a limit that is too low. |

Needs the APM and infrastructure agents (not installed yet, see README): API error rate and p95 latency, VM CPU/memory saturation, crash loops.
