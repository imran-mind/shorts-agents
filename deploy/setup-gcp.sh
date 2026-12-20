#!/usr/bin/env bash
# One-time Google Cloud setup for Shorts Agent (E15). Safe to run again: everything that exists is kept.
# Needs: gcloud signed in as the owner (gcloud auth login), a project with billing linked, and gh signed in.
#   PROJECT=<project-id> bash deploy/setup-gcp.sh
# Optional: REGION (asia-south1) ZONE (asia-south1-a) MACHINE (e2-standard-4) DISK_GB (100) GITHUB_REPO (imran-mind/shorts-agents)
set -euo pipefail
PROJECT="${PROJECT:?set PROJECT to your Google Cloud project id}"
REGION="${REGION:-asia-south1}"
ZONE="${ZONE:-asia-south1-a}"
MACHINE="${MACHINE:-e2-standard-4}"
DISK_GB="${DISK_GB:-100}"
REPO=shorts
VM=shorts-vm
GITHUB_REPO="${GITHUB_REPO:-imran-mind/shorts-agents}"
BUCKET="shorts-videos-${PROJECT}"
VM_SA="shorts-vm@${PROJECT}.iam.gserviceaccount.com"
DEPLOY_SA="shorts-deploy@${PROJECT}.iam.gserviceaccount.com"
HERE="$(cd "$(dirname "$0")" && pwd)"
g() { gcloud --project="$PROJECT" --quiet "$@"; }
# Git Bash on Windows: gcloud is a Windows program, so file paths go to it in Windows form.
winpath() { if command -v cygpath >/dev/null; then cygpath -w "$1"; else echo "$1"; fi; }
exists() { "$@" >/dev/null 2>&1; }
step() { printf '\n== %s\n' "$*"; }

step "APIs"
g services enable compute.googleapis.com storage.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com \
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com iap.googleapis.com cloudresourcemanager.googleapis.com
NUMBER="$(g projects describe "$PROJECT" --format='value(projectNumber)')"

step "Artifact Registry: $REPO ($REGION)"
exists g artifacts repositories describe "$REPO" --location="$REGION" ||
  g artifacts repositories create "$REPO" --location="$REGION" --repository-format=docker --description="Shorts Agent images"

step "Bucket gs://$BUCKET (private; user videos older than 30 days are deleted as a safety net)"
exists g storage buckets describe "gs://$BUCKET" ||
  g storage buckets create "gs://$BUCKET" --location="$REGION" --uniform-bucket-level-access --public-access-prevention
# Only users/ expires: website files such as hero-media/ are kept.
LIFECYCLE="$(mktemp)"
echo '{"rule":[{"action":{"type":"Delete"},"condition":{"age":30,"matchesPrefix":["users/"]}}]}' > "$LIFECYCLE"
g storage buckets update "gs://$BUCKET" --lifecycle-file="$(winpath "$LIFECYCLE")"
rm -f "$LIFECYCLE"

step "Service accounts"
exists g iam service-accounts describe "$VM_SA" || g iam service-accounts create shorts-vm --display-name="Shorts Agent VM"
exists g iam service-accounts describe "$DEPLOY_SA" || g iam service-accounts create shorts-deploy --display-name="Shorts Agent deploy (GitHub Actions)"
# The VM: only its bucket, pulling images, reading its secret, writing logs.
g storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:$VM_SA" --role=roles/storage.objectAdmin --condition=None >/dev/null
# The deploy account: reads only the website's hero videos (#110), never the users' videos.
g storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:$DEPLOY_SA" --role=roles/storage.objectViewer \
  --condition="title=hero-media-only,expression=resource.name.startsWith('projects/_/buckets/$BUCKET/objects/hero-media/')" >/dev/null
g artifacts repositories add-iam-policy-binding "$REPO" --location="$REGION" --member="serviceAccount:$VM_SA" --role=roles/artifactregistry.reader >/dev/null
g projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$VM_SA" --role=roles/logging.logWriter --condition=None >/dev/null
# GitHub Actions: push images, reach the VM through IAP with OS Login (sudo), act as the VM's account.
g artifacts repositories add-iam-policy-binding "$REPO" --location="$REGION" --member="serviceAccount:$DEPLOY_SA" --role=roles/artifactregistry.writer >/dev/null
for role in roles/compute.instanceAdmin.v1 roles/iap.tunnelResourceAccessor roles/compute.osAdminLogin; do
  g projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$DEPLOY_SA" --role="$role" --condition=None >/dev/null
done
g iam service-accounts add-iam-policy-binding "$VM_SA" --member="serviceAccount:$DEPLOY_SA" --role=roles/iam.serviceAccountUser >/dev/null

step "Secret shorts-env (the production .env)"
exists g secrets describe shorts-env || g secrets create shorts-env --replication-policy=automatic
if [ -f "$HERE/prod.env" ]; then
  g secrets versions add shorts-env --data-file="$(winpath "$HERE/prod.env")" >/dev/null && echo "uploaded deploy/prod.env as a new version"
else
  echo "deploy/prod.env not found: copy deploy/prod.env.example to deploy/prod.env, fill it, and run this again"
fi
g secrets add-iam-policy-binding shorts-env --member="serviceAccount:$VM_SA" --role=roles/secretmanager.secretAccessor >/dev/null

step "Network: static IP, firewall (web 80/443; SSH only through IAP)"
exists g compute addresses describe shorts-ip --region="$REGION" || g compute addresses create shorts-ip --region="$REGION"
IP="$(g compute addresses describe shorts-ip --region="$REGION" --format='value(address)')"
exists g compute firewall-rules describe shorts-web || g compute firewall-rules create shorts-web --allow=tcp:80,tcp:443 --target-tags=shorts-web
exists g compute firewall-rules describe shorts-iap-ssh || g compute firewall-rules create shorts-iap-ssh --allow=tcp:22 --source-ranges=35.235.240.0/20 --target-tags=shorts-web

step "VM $VM ($MACHINE, ${DISK_GB} GB, $ZONE)"
exists g compute instances describe "$VM" --zone="$ZONE" ||
  g compute instances create "$VM" --zone="$ZONE" --machine-type="$MACHINE" \
    --image-family=debian-12 --image-project=debian-cloud --boot-disk-size="${DISK_GB}GB" --boot-disk-type=pd-balanced \
    --address="$IP" --tags=shorts-web --service-account="$VM_SA" --scopes=cloud-platform \
    --metadata=enable-oslogin=TRUE --metadata-from-file=startup-script="$(winpath "$HERE/vm-startup.sh")" --shielded-secure-boot

step "Workload Identity Federation for $GITHUB_REPO (no keys)"
exists g iam workload-identity-pools describe github --location=global ||
  g iam workload-identity-pools create github --location=global --display-name="GitHub Actions"
exists g iam workload-identity-pools providers describe github --location=global --workload-identity-pool=github ||
  g iam workload-identity-pools providers create-oidc github --location=global --workload-identity-pool=github \
    --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
    --attribute-condition="assertion.repository=='${GITHUB_REPO}'"
g iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/${NUMBER}/locations/global/workloadIdentityPools/github/attribute.repository/${GITHUB_REPO}" >/dev/null
WIF_PROVIDER="projects/${NUMBER}/locations/global/workloadIdentityPools/github/providers/github"

SITE="${IP//./-}.sslip.io"
step "GitHub repository variables ($GITHUB_REPO)"
declare -A VARS=([GCP_PROJECT]="$PROJECT" [GCP_REGION]="$REGION" [GCP_ZONE]="$ZONE" [GAR_REPO]="$REPO" [VM_NAME]="$VM"
  [WIF_PROVIDER]="$WIF_PROVIDER" [DEPLOY_SA]="$DEPLOY_SA" [BLOB_BUCKET]="$BUCKET" [SITE]="$SITE")
for k in "${!VARS[@]}"; do
  if command -v gh >/dev/null; then gh variable set "$k" --repo "$GITHUB_REPO" --body "${VARS[$k]}" >/dev/null && echo "set $k"; else echo "$k=${VARS[$k]}"; fi
done

cat <<EOF

Done. The dashboard will be at https://${SITE} after the first deploy (push to main, or run the Deploy workflow).
Still to do by hand:
  - MongoDB: allow ${IP} in your cluster's Network Access.
  - Google OAuth client (Connect YouTube): add https://${SITE}/api/youtube/callback as an authorized redirect URI.
  - Your own domain (optional): point its A record to ${IP}, then: gh variable set SITE --body <domain>;
    gh variable set SITE_ALIASES --body "www.<domain>, ${SITE}"; add https://<domain>/api/youtube/callback to the OAuth client; re-run Deploy.
  - Music (optional): gcloud compute scp --recurse backend/video/public/music/* ${VM}:/opt/shorts/state/music/ --zone=${ZONE} --tunnel-through-iap --project=${PROJECT}
EOF
