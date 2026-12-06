#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-deepspace-460917}"
REGION="${REGION:-asia-south1}"
SERVICE_NAME="${SERVICE_NAME:-target-half-marathon}"
BUCKET_NAME="${BUCKET_NAME:-${PROJECT_ID}-target-half-marathon-data}"
APP_BASE_URL="${APP_BASE_URL:-https://target-half-marathon-149217036778.asia-south1.run.app}"

echo "Ensuring persistent Cloud Storage bucket gs://${BUCKET_NAME} exists..."
if ! gcloud storage buckets describe "gs://${BUCKET_NAME}" --project "${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${BUCKET_NAME}" \
    --project "${PROJECT_ID}" \
    --location "${REGION}" \
    --uniform-bucket-level-access
fi

SECRET_ID_NAME=""
SECRET_KEY_NAME=""
if gcloud secrets describe STRAVA_CLIENT_ID --project "${PROJECT_ID}" >/dev/null 2>&1 \
  && gcloud secrets describe STRAVA_CLIENT_SECRET --project "${PROJECT_ID}" >/dev/null 2>&1; then
  SECRET_ID_NAME="STRAVA_CLIENT_ID"
  SECRET_KEY_NAME="STRAVA_CLIENT_SECRET"
elif gcloud secrets describe strava-client-id --project "${PROJECT_ID}" >/dev/null 2>&1 \
  && gcloud secrets describe strava-client-secret --project "${PROJECT_ID}" >/dev/null 2>&1; then
  SECRET_ID_NAME="strava-client-id"
  SECRET_KEY_NAME="strava-client-secret"
fi

SECRET_FLAGS=()
if [[ -n "${SECRET_ID_NAME}" && -n "${SECRET_KEY_NAME}" ]]; then
  echo "Binding Strava OAuth secrets (${SECRET_ID_NAME}, ${SECRET_KEY_NAME}) from Secret Manager..."
  PROJECT_NUMBER="$(gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)')"
  RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
  gcloud secrets add-iam-policy-binding "${SECRET_ID_NAME}" \
    --project "${PROJECT_ID}" \
    --member "serviceAccount:${RUNTIME_SA}" \
    --role "roles/secretmanager.secretAccessor" >/dev/null 2>&1 || true
  gcloud secrets add-iam-policy-binding "${SECRET_KEY_NAME}" \
    --project "${PROJECT_ID}" \
    --member "serviceAccount:${RUNTIME_SA}" \
    --role "roles/secretmanager.secretAccessor" >/dev/null 2>&1 || true
  SECRET_FLAGS+=(--set-secrets "STRAVA_CLIENT_ID=${SECRET_ID_NAME}:latest,STRAVA_CLIENT_SECRET=${SECRET_KEY_NAME}:latest")
else
  echo "Note: Strava secrets not found in Secret Manager; deploying without Strava OAuth env vars."
fi

echo "Deploying ${SERVICE_NAME} to Google Cloud Run (project: ${PROJECT_ID}, region: ${REGION})..."

gcloud run deploy "${SERVICE_NAME}" \
  --quiet \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --source . \
  --execution-environment gen2 \
  --add-volume "name=tracker-storage,type=cloud-storage,bucket=${BUCKET_NAME}" \
  --add-volume-mount "volume=tracker-storage,mount-path=/app/storage" \
  --set-env-vars "PERSISTENT_DIR=/app/storage,APP_BASE_URL=${APP_BASE_URL}" \
  ${SECRET_FLAGS[@]+"${SECRET_FLAGS[@]}"} \
  --allow-unauthenticated \
  --max-instances 1 \
  --memory 512Mi \
  --cpu 1

echo "Deployment complete!"
