#!/usr/bin/env bash
# Runs on the VM (E15), started by GitHub Actions after it pushed the images: `sudo /opt/shorts/vm-deploy.sh <tag>`.
# Pulls .env from Secret Manager, prepares the state folders, starts the new images, checks the API answers.
set -euo pipefail
TAG="${1:?usage: vm-deploy.sh <image tag>}"
[[ "$TAG" =~ ^[A-Za-z0-9._-]{1,128}$ ]] || { echo "bad tag: $TAG" >&2; exit 2; }
cd /opt/shorts
# shellcheck source=/dev/null
source /opt/shorts/deploy.conf   # PROJECT REGION REPO BLOB_BUCKET SITE [SITE_ALIASES] (written by the Deploy workflow)
# S15.8: the names that redirect to SITE; never empty, or Caddy would get a site with no address.
SITE_ALIASES="${SITE_ALIASES:-www.${SITE}}"

export IMAGE="${REGION}-docker.pkg.dev/${PROJECT}/${REPO}/app:${TAG}"
export WEB_IMAGE="${REGION}-docker.pkg.dev/${PROJECT}/${REPO}/web:${TAG}"
export BLOB_BUCKET SITE SITE_ALIASES

# Secrets: only on this disk, readable by root (Docker reads it), never in an image or in Git.
umask 077
gcloud secrets versions access latest --secret=shorts-env --project="$PROJECT" > /opt/shorts/.env.new
mv /opt/shorts/.env.new /opt/shorts/.env
umask 022

# State on the VM's disk, owned by the app's user (node, uid 1000).
S=/opt/shorts/state
mkdir -p $S/data $S/video-out $S/voice $S/images $S/music $S/scripts $S/plans $S/timing $S/archive $S/claude $S/caddy-data $S/caddy-config
[ -s $S/scripts.json ] || echo '{}' > $S/scripts.json
chown -R 1000:1000 $S/data $S/video-out $S/voice $S/images $S/music $S/scripts $S/plans $S/timing $S/archive $S/claude $S/scripts.json

# Free disk before pulling: every image no container uses (the running ones stay), stopped containers and the
# build cache. Each deploy adds ~2 GB of images; deleting only week-old ones filled the disk (ENOSPC on start-up).
docker container prune -f >/dev/null || true
docker image prune -af >/dev/null || true
docker builder prune -af >/dev/null 2>&1 || true
df -h / | tail -1 | awk '{print "disk before pull: " $4 " free of " $2}'

gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet >/dev/null 2>&1
docker compose -f /opt/shorts/compose.yml pull --quiet
docker compose -f /opt/shorts/compose.yml up -d --remove-orphans
docker image prune -af >/dev/null || true

for i in $(seq 1 30); do
  if curl -fsS -H "Host: 127.0.0.1:4788" http://127.0.0.1:4788/api/auth/me >/dev/null; then
    echo "deployed ${TAG}: https://${SITE}"
    exit 0
  fi
  sleep 2
done
echo "the API didn't answer after the deploy:" >&2
docker compose -f /opt/shorts/compose.yml logs --tail=80 api >&2
exit 1
