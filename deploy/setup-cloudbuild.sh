#!/usr/bin/env bash
# Deploys without GitHub Actions (2026-12-12): a Cloud Build trigger runs cloudbuild.yaml on every push to main.
# One time, after deploy/setup-gcp.sh, and after connecting GitHub in the console (Cloud Build → Repositories →
# 2nd gen → Create host connection: GitHub, region asia-south1, name "github", install the Cloud Build app on
# imran-mind/shorts-agents only → Link repository → shorts-agents). Safe to run again.
#   PROJECT=<project-id> bash deploy/setup-cloudbuild.sh
# Optional: REGION (asia-south1) SITE (lets-gosocial.com) SITE_ALIASES (default: www.SITE, <ip>.sslip.io)
set -euo pipefail
PROJECT="${PROJECT:?set PROJECT to your Google Cloud project id}"
REGION="${REGION:-asia-south1}"
SITE="${SITE:-lets-gosocial.com}"
DEPLOY_SA="shorts-deploy@${PROJECT}.iam.gserviceaccount.com"
g() { gcloud --project="$PROJECT" --quiet "$@"; }
step() { printf '\n== %s\n' "$*"; }

step "APIs"
g services enable cloudbuild.googleapis.com

step "The deploy account may run builds and write their logs (it already pushes images and reaches the VM)"
for role in roles/logging.logWriter roles/cloudbuild.builds.builder; do
  g projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$DEPLOY_SA" --role="$role" --condition=None >/dev/null && echo "granted $role"
done

IP="$(g compute addresses describe shorts-ip --region="$REGION" --format='value(address)' 2>/dev/null || true)"
SITE_ALIASES="${SITE_ALIASES:-www.${SITE}${IP:+, ${IP//./-}.sslip.io}}"
REPO="projects/${PROJECT}/locations/${REGION}/connections/github/repositories/shorts-agents"
g builds repositories describe shorts-agents --connection=github --region="$REGION" >/dev/null 2>&1 || {
  echo "GitHub isn't linked yet: Cloud Build → Repositories → 2nd gen → Create host connection (GitHub, $REGION, name github) → Link repository shorts-agents. Then run this again." >&2
  exit 1
}

step "Trigger deploy-main: push to main → cloudbuild.yaml"
SUBS="_REGION=${REGION},_SITE=${SITE},_SITE_ALIASES=${SITE_ALIASES}"
if g builds triggers describe deploy-main --region="$REGION" >/dev/null 2>&1; then
  g builds triggers update github deploy-main --region="$REGION" --update-substitutions="$SUBS" >/dev/null
  echo "updated"
else
  g builds triggers create github --name=deploy-main --region="$REGION" --repository="$REPO" \
    --branch-pattern='^main$' --build-config=cloudbuild.yaml \
    --service-account="projects/${PROJECT}/serviceAccounts/${DEPLOY_SA}" --substitutions="$SUBS" >/dev/null
  echo "created"
fi

step "First deploy of main"
g builds triggers run deploy-main --region="$REGION" --branch=main --format='value(metadata.build.logUrl)'
echo "Follow it at the link above. From now on every merge to main deploys by itself."
