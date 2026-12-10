# E30 · Observability with New Relic (issue #22)

[← Backlog](../backlog.md)

**Phase:** 27 · **Goal:** one place to see the pipeline's health, every AI call's cost and the business, with alerts · **Milestone:** an engineer finds one video's events by its runId in under a minute, and the dashboards fill on prod

Setup, the "to verify" list and what waits for the owner are in `docs/observability/README.md`.

### S30.1 Custom events, typed
Status: done (2026-12-10)
- [x] `trackEvent()` with a typed catalog; unknown attributes dropped; batched and posted with `fetch` (no package); off without keys; never throws.

### S30.2 Pipeline and AI events
Status: done (2026-12-10) · Depends on: S30.1
- [x] Every stage (`ok` / `failed` / `paused`, time, cost, AI), the outcome once, the cost breakdown; every AI call and failed attempt (metadata only).

### S30.3 Business events
Status: done (2026-12-10) · Depends on: S30.1
- [x] Sign-ups, sign-ins, videos started (with layout, language, template, writer, angle, review), reviews, approvals, publishing, voice clones, quota hits.

### S30.4 Dashboards and alerts as code
Status: done (2026-12-10) · Depends on: S30.2
- [x] `deploy/newrelic/dashboard.json` (pipeline, AI cost, business) and `docs/observability/alerts.md` with thresholds and runbook lines.

### S30.5 APM agent
Status: todo (needs the owner's approval: a new library)
- [ ] `newrelic` in the API and jobs: transactions by route, errors, MongoDB, external calls, distributed tracing; app names per service and environment.

### S30.6 Browser agent
Status: todo (needs the owner's approval: the CSP)
- [ ] Core Web Vitals, JS errors, SPA routes, mobile vs desktop; session replay off.

### S30.7 Logs and infrastructure
Status: todo
- [ ] Log forwarding with trace ids; the infrastructure agent on the VM; MongoDB (Atlas integration).

### S30.8 Deployment markers
Status: todo
- [ ] Change tracking from the Deploy workflow (a User API key as a secret).

### S30.9 Owner checks
Status: todo
- [ ] The account and keys; the Event API details checked against New Relic's docs; dashboard imported; alerts created.
