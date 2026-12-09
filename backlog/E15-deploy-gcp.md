# E15 · Deploy to Google Cloud with CI/CD; videos in Cloud Storage

[← Backlog](../backlog.md)

**Phase:** 12 · **Goal:** the dashboard online for every user on Google Cloud, deployed by GitHub Actions; video files in Cloud Storage, deleted one day after they're done · **Milestone:** a push to `main` deploys; a video plays from the bucket; a rejected video's file and MongoDB entry are gone a day later

Owner decisions (2026-12-05):
- **Hosting:** one Compute Engine VM with Docker (Caddy for HTTPS).
- **Database:** the owner's own MongoDB.
- **Address:** a free `<ip>.sslip.io` address until there is a domain. Since 2026-12-09: **lets-gosocial.com** (S15.8).
- **Deletion:**
  - rejected → 1 day after the reject;
  - approved → 1 day after it's on YouTube.
  - The bucket file and the MongoDB entry both go.
- **Approved tools:**
  - Docker, Caddy, GitHub Actions
  - Google Cloud: Compute Engine, Cloud Storage (plain `fetch`, no SDK), Artifact Registry, Secret Manager, Workload Identity Federation

### S15.1 Videos in Cloud Storage
Status: done (2026-12-05) · Depends on: S14.9
- [x] `lib/blob.ts`: upload, ranged read, download and delete over the GCS JSON API with `fetch`, using the VM's token from the metadata server. It is off without `BLOB_BUCKET`.
- [x] When approval asks, the MP4, cover and sheet are uploaded to `users/<userId>/<episode>/v<n>-…`; a new version replaces the old objects. `run.blob` and the MongoDB video entry keep only the `gs://` URLs.
- [x] `/media?p=gs://…` streams with Range, only under the user's own prefix.
- [x] Publish, draft and the thumbnail use the working copy, or download the file back. The archive keeps no media with a bucket.

### S15.2 Deleted one day after done
Status: done (2026-12-05) · Depends on: S15.1
- [x] A video is done when it is rejected (the decision), or when it is approved and on YouTube (the private draft or the scheduled upload, `publish.uploadedAt`). An approved video still waiting for its slot is never deleted.
- [x] One day after done, the tick deletes the objects and local files and marks `run.expired`. That save deletes the MongoDB entry, and it is never re-created.
- [x] Video drafts shows "Video deleted 1 day after it was …". A 30-day bucket lifecycle rule is the safety net.

### S15.3 Container image
Status: done (2026-12-05) · Depends on: none
- [x] `Dockerfile` with two targets:
  - `app`: Node 22, Chrome libraries for Remotion, Kokoro in its venv (CPU torch, model fetched at build), the Claude Code CLI, running as a non-root user.
  - `web`: Caddy with the built dashboard.
- [x] `deploy/compose.yml` runs `api`, `tick` (every 30 minutes) and `web` on the host network, so the API stays on 127.0.0.1. State lives on the VM disk.

### S15.4 Google Cloud setup
Status: done (2026-12-05) · Depends on: S15.3
- [x] `deploy/setup-gcp.sh` is idempotent and sets up:
  - the APIs, Artifact Registry, and a private bucket with a lifecycle rule
  - the VM and deploy service accounts, with least privilege
  - the `shorts-env` secret from `deploy/prod.env`
  - a static IP, firewall rules (80/443; SSH only through IAP), and the VM with OS Login
  - Workload Identity Federation limited to this repository
  - the GitHub repository variables

### S15.5 CI
Status: done (2026-12-05) · Depends on: none
- [x] `.github/workflows/ci.yml` runs on every push and pull request:
  - typecheck
  - unit and MongoDB tests (a `mongo:7` service)
  - Playwright, with traces kept on failure
  - a build of both images

### S15.6 CD
Status: done (2026-12-05) · Depends on: S15.4, S15.5
- [x] `.github/workflows/deploy.yml` runs after CI passes on `main`, or by hand:
  1. authenticates keyless through WIF;
  2. builds the images and pushes them to Artifact Registry (tagged with the commit);
  3. runs `vm-deploy.sh` on the VM over IAP. That script pulls `.env` from Secret Manager, runs `compose up`, and checks the API's health.
  4. does a public smoke check.
  - Deploys never overlap.

### S15.7 First deploy and owner check
Status: todo · Depends on: S15.6
- [ ] Owner:
  - `gcloud auth login` as shaikhimrandev@gmail.com
  - a project with billing
  - `deploy/prod.env` filled
  - `setup-gcp.sh` run
  - the MongoDB network rule
  - the OAuth redirect URI
- [ ] The first deploy is green.
- [ ] On `https://<site>`:
  - log in
  - make a video, which plays from the bucket
  - reject it; a day later, its file and MongoDB entry are gone.

### S15.8 Our own domain: lets-gosocial.com
Status: done (2026-12-09) · Depends on: S15.6
Owner (2026-12-09): the site moves to lets-gosocial.com (bought at Hostinger); www and the old sslip.io address redirect to it.
- [x] Hostinger DNS: `A @ → 34.93.218.162` (the VM's static IP, TTL 300), `CNAME www → lets-gosocial.com`; no `AAAA` or CAA in the way.
- [x] `SITE_ALIASES` (repository variable → `deploy.conf` → the web container): each name gets a certificate and a permanent redirect to the same path on `SITE`; `vm-deploy.sh` defaults it to `www.SITE`.
- [x] Repository variables `SITE=lets-gosocial.com`, `SITE_ALIASES="www.lets-gosocial.com, 34-93-218-162.sslip.io"`.
- [x] The OAuth client has `https://lets-gosocial.com/api/youtube/callback`; Profile → Connections shows it to users with their own YouTube app.
- [x] Deploy green; `https://lets-gosocial.com` serves the dashboard with a valid certificate; www and the old address redirect; the owner signs in there.
- [x] Found on the way: Connect YouTube needs a **Web application** OAuth client (a Desktop client only accepts 127.0.0.1); the owner made one with both redirect URIs (the site and `http://127.0.0.1:4789/api/youtube/callback`) and saved it in Connections. While the consent screen is in Testing, Google warns "hasn't verified this app" and the connection lasts 7 days.
