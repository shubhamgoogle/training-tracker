#!/usr/bin/env bash
set -euo pipefail

# Portable Google Cloud Run deployment script for Target Half Marathon.
# Override any setting via environment variables to deploy into any GCP project:
#   PROJECT_ID=my-gcp-project REGION=us-central1 SERVICE_NAME=target-half-marathon ./deploy.sh

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
if [[ -z "${PROJECT_ID}" || "${PROJECT_ID}" == "(unset)" ]]; then
  echo "Error: No GCP project configured." >&2
  echo "Run 'gcloud config set project YOUR_PROJECT_ID' or invoke: PROJECT_ID=YOUR_PROJECT_ID ./deploy.sh" >&2
  exit 1
fi

REGION="${REGION:-asia-south1}"
SERVICE_NAME="${SERVICE_NAME:-target-half-marathon}"
BUCKET_NAME="${BUCKET_NAME:-${PROJECT_ID}-${SERVICE_NAME}-data}"
APP_BASE_URL="${APP_BASE_URL:-}"
ALLOW_UNAUTH="${ALLOW_UNAUTH:-true}"

echo "=== Target Half Marathon — Cloud Run Deployment ==="
echo "Project : ${PROJECT_ID}"
echo "Region  : ${REGION}"
echo "Service : ${SERVICE_NAME}"
echo "Bucket  : gs://${BUCKET_NAME}"

echo "Enabling required Google Cloud APIs (idempotent)..."
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  storage.googleapis.com \
  secretmanager.googleapis.com \
  --project "${PROJECT_ID}" >/dev/null

PROJECT_NUMBER="$(gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)')"
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

echo "Ensuring persistent Cloud Storage bucket gs://${BUCKET_NAME} exists..."
if ! gcloud storage buckets describe "gs://${BUCKET_NAME}" --project "${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${BUCKET_NAME}" \
    --project "${PROJECT_ID}" \
    --location "${REGION}" \
    --uniform-bucket-level-access
fi

echo "Granting Cloud Run runtime service account access to gs://${BUCKET_NAME}..."
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET_NAME}" \
  --project "${PROJECT_ID}" \
  --member "serviceAccount:${RUNTIME_SA}" \
  --role "roles/storage.objectAdmin" >/dev/null 2>&1 || true

SECRET_BINDINGS=()

bind_secret_pair() {
  local env_id="$1"
  local env_secret="$2"
  local sec_id="$3"
  local sec_secret="$4"
  if gcloud secrets describe "${sec_id}" --project "${PROJECT_ID}" >/dev/null 2>&1 \
    && gcloud secrets describe "${sec_secret}" --project "${PROJECT_ID}" >/dev/null 2>&1; then
    echo "Binding ${env_id} & ${env_secret} from Secret Manager (${sec_id}, ${sec_secret})..."
    gcloud secrets add-iam-policy-binding "${sec_id}" \
      --project "${PROJECT_ID}" \
      --member "serviceAccount:${RUNTIME_SA}" \
      --role "roles/secretmanager.secretAccessor" >/dev/null 2>&1 || true
    gcloud secrets add-iam-policy-binding "${sec_secret}" \
      --project "${PROJECT_ID}" \
      --member "serviceAccount:${RUNTIME_SA}" \
      --role "roles/secretmanager.secretAccessor" >/dev/null 2>&1 || true
    SECRET_BINDINGS+=("${env_id}=${sec_id}:latest" "${env_secret}=${sec_secret}:latest")
    return 0
  fi
  return 1
}

# Auto-bind Strava OAuth credentials if present in Secret Manager
if ! bind_secret_pair STRAVA_CLIENT_ID STRAVA_CLIENT_SECRET STRAVA_CLIENT_ID STRAVA_CLIENT_SECRET; then
  bind_secret_pair STRAVA_CLIENT_ID STRAVA_CLIENT_SECRET strava-client-id strava-client-secret || true
fi

# Auto-bind Google Health (Fitbit) OAuth credentials if present in Secret Manager
if ! bind_secret_pair GOOGLE_HEALTH_CLIENT_ID GOOGLE_HEALTH_CLIENT_SECRET GOOGLE_HEALTH_CLIENT_ID GOOGLE_HEALTH_CLIENT_SECRET; then
  bind_secret_pair GOOGLE_HEALTH_CLIENT_ID GOOGLE_HEALTH_CLIENT_SECRET google-health-client-id google-health-client-secret || true
fi

ENV_VARS="PERSISTENT_DIR=/app/storage"
if [[ -n "${APP_BASE_URL}" ]]; then
  ENV_VARS="${ENV_VARS},APP_BASE_URL=${APP_BASE_URL}"
fi

DEPLOY_FLAGS=(
  --quiet
  --project "${PROJECT_ID}"
  --region "${REGION}"
  --source .
  --execution-environment gen2
  --add-volume "name=tracker-storage,type=cloud-storage,bucket=${BUCKET_NAME}"
  --add-volume-mount "volume=tracker-storage,mount-path=/app/storage"
  --set-env-vars "${ENV_VARS}"
  --max-instances 1
  --memory 512Mi
  --cpu 1
)

if [[ ${#SECRET_BINDINGS[@]} -gt 0 ]]; then
  JOINED_SECRETS="$(IFS=,; echo "${SECRET_BINDINGS[*]}")"
  DEPLOY_FLAGS+=(--set-secrets "${JOINED_SECRETS}")
fi

if [[ "${ALLOW_UNAUTH}" == "true" ]]; then
  DEPLOY_FLAGS+=(--allow-unauthenticated)
fi

echo "Deploying ${SERVICE_NAME} to Google Cloud Run..."
gcloud run deploy "${SERVICE_NAME}" "${DEPLOY_FLAGS[@]}"

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --format='value(status.url)')"
SERVICE_HOST="${SERVICE_URL#https://}"

echo ""
echo "=== Deployment Complete! ==="
echo "Live App URL                 : ${SERVICE_URL}"
echo "Strava Callback Domain       : ${SERVICE_HOST}"
echo "Google Health Redirect URI   : ${SERVICE_URL}/api/google-health/callback"
