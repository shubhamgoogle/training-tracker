# Target Half Marathon — 7-Week Training Studio

A zero-dependency, mobile-first training studio and health telemetry app built with Python standard library (`http.server` + `sqlite3`) and vanilla HTML/CSS/JS, designed to run locally or deploy in one command to **Google Cloud Run** with persistent Cloud Storage backups.

---

## Key Features

### 1. 7-Week Half Marathon Training Plan (`static/program_data.js`)
- **Today's Workout Studio**: Focused daily checklist with built-in rest/walk-break timer, quick-feel training log notes, one-tap **Swap Day** within any week, and compact Strava + Fitbit status strips.
- **Automatic Volume Scaling**: Week 4 deload (`2 sets`) and Week 7 race taper (light Gym A/B, skip Saturday Gym C, race day `21.1 km`).
- **Progress & Stats**: Stadium track completion ring, live race countdown, 7-week planned vs. Strava actual mileage ramp chart, and mileage breakdown table.
- **7-Week Schedule & Print Plan**: Full calendar view with clean print stylesheet (`🖨 Print Plan`).
- **Gym A / B / C Reference**, **Pace Lab & Fuelling Calculator**, **Rules & Taper Guide**, and **Dark / Light Theme** toggle.

### 2. Strava Sync (OAuth 2.0 BFF + CSV Import)
- Connect via Strava OAuth 2.0 (tokens stay server-side in SQLite; auto-refreshed) or upload Strava's `activities.csv` with zero API keys.
- Automatically overlays actual logged runs onto your 7-week volume chart and matches scheduled run days.

### 3. Fitbit / Google Health API v4 Sync + Interactive Charts
- Pulls **16 concurrent Fitbit data streams** via `health.googleapis.com/v4`:
  - **Sleep & Architecture**: Total sleep + Deep / REM / Light / Awake stage bar
  - **Recovery Vitals**: Resting HR, HRV (RMSSD), SpO2, Respiratory Rate, VO2 Max
  - **Body Composition**: Weight & Body Fat %
  - **Daily Activity**: Steps, Total Calories Burned, Active Zone Minutes, Moderate/Vigorous Minutes, Distance
  - **Workouts / Exercises**: Gym sessions, runs, treadmill workouts, and walks
  - **Nutrition & Hydration**: Food calories, net energy balance vs. burn, Protein (with 160–180 g target meter), Carbs, Fat, Fiber, Sugar, Sodium, Water (ml), and meal logs
- **Date & Date-Range Filter Bar**: Inspect any single day (`← Prev` / date picker / `Next →`) or roll up averages & totals across `7D`, `14D`, `30D`, `7-Wk Block`, or any `Custom` range (with `↻ Fetch Range` to pull historical windows on demand).
- **Interactive Metric Charts**: Click any of the 13 metric boxes (Weight, Steps, Sleep, RHR, HRV, Calories, Protein, etc.) to render an interactive **Bar or Line/Area SVG chart** synced to your selected date range.

---

## Project Structure

```text
training-tracker/
├── server.py               # Python stdlib HTTP server, SQLite + GCS snapshot sync, OAuth BFF
├── static/
│   ├── index.html          # Studio sidebar UI layout
│   ├── styles.css          # Carbon Dark & Alabaster Light themes + mobile responsive drawer
│   ├── program_data.js     # Customizable 7-week plan, exercises, paces & rules
│   ├── app.js              # Pure DOM/SVG frontend (no frameworks, no build step)
│   └── manifest.json       # PWA manifest
├── deploy.sh               # Portable 1-command Google Cloud Run deployment script
├── Dockerfile              # Non-root Python 3.12-slim container
├── env.py.example          # Template for local OAuth secrets (copy to env.py)
└── data/                   # Local SQLite DB & JSON snapshot (gitignored)
```

---

## 1. Run Locally

Requires **Python 3.10+** (zero `pip install` needed).

```bash
# Optional: configure Strava / Fitbit OAuth credentials for local dev
cp env.py.example env.py
# Edit env.py with your Client IDs & Secrets (env.py is gitignored & dockerignored)

# Start local server
python3 server.py
```

Open **`http://127.0.0.1:8080`** in your browser.

> **Important:** Always use `http://127.0.0.1:8080` (not `localhost`) when testing OAuth locally so your session cookie host matches the redirect URI.

---

## 2. Deploy to Any Google Cloud Project (Replicable Setup)

`deploy.sh` contains **no hardcoded GCP project IDs or service URLs** — it works in any Google Cloud project out of the box.

### Step A — Point `gcloud` to your target project
```bash
gcloud auth login
gcloud config set project YOUR_GCP_PROJECT_ID
```

### Step B — (Optional) Store OAuth Secrets in Secret Manager
If you want Strava and/or Fitbit sync in Cloud Run, create the secrets once in your target GCP project. `deploy.sh` automatically detects them, grants access to the Cloud Run runtime service account, and mounts them securely as environment variables:

```bash
# Strava OAuth (optional)
printf '%s' 'YOUR_STRAVA_CLIENT_ID'     | gcloud secrets create STRAVA_CLIENT_ID --data-file=- --project YOUR_GCP_PROJECT_ID
printf '%s' 'YOUR_STRAVA_CLIENT_SECRET' | gcloud secrets create STRAVA_CLIENT_SECRET --data-file=- --project YOUR_GCP_PROJECT_ID

# Google Health / Fitbit OAuth (optional)
printf '%s' 'YOUR_GOOGLE_CLIENT_ID'     | gcloud secrets create GOOGLE_HEALTH_CLIENT_ID --data-file=- --project YOUR_GCP_PROJECT_ID
printf '%s' 'YOUR_GOOGLE_CLIENT_SECRET' | gcloud secrets create GOOGLE_HEALTH_CLIENT_SECRET --data-file=- --project YOUR_GCP_PROJECT_ID
```

*(If a secret already exists and you want to rotate its value, use `gcloud secrets versions add SECRET_NAME --data-file=- --project YOUR_GCP_PROJECT_ID`.)*

### Step C — Deploy with One Command
```bash
chmod +x deploy.sh

# Uses your active gcloud project, region=asia-south1, service=target-half-marathon:
./deploy.sh

# Or override any setting for a brand-new project / region / service name:
PROJECT_ID=my-new-project REGION=us-central1 SERVICE_NAME=my-marathon-app ./deploy.sh
```

What `deploy.sh` does automatically:
1. Enables required APIs (`run`, `cloudbuild`, `artifactregistry`, `storage`, `secretmanager`).
2. Creates a dedicated Cloud Storage bucket (`gs://<PROJECT_ID>-<SERVICE_NAME>-data`) and grants the Cloud Run runtime service account `roles/storage.objectAdmin` so `state_backup.json` persists across container restarts.
3. Auto-binds any Strava / Google Health secrets found in Secret Manager.
4. Deploys to Cloud Run (`gen2`, `max-instances=1`, `512Mi` RAM) and prints your live URL plus exact OAuth callback URLs.

### Supported `deploy.sh` Environment Overrides
| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PROJECT_ID` | Active `gcloud` project | Target Google Cloud project ID |
| `REGION` | `asia-south1` | Cloud Run & Cloud Storage region |
| `SERVICE_NAME` | `target-half-marathon` | Cloud Run service name |
| `BUCKET_NAME` | `<PROJECT_ID>-<SERVICE_NAME>-data` | Persistent GCS bucket for state snapshot |
| `APP_BASE_URL` | *(auto-detected from `*.run.app` Host)* | Set only if using a custom domain |
| `ALLOW_UNAUTH` | `true` | Set `false` if org policy blocks `allUsers` (use IAP/IAM auth) |

---

## 3. OAuth Provider Setup (First Time per Project / URL)

After running `./deploy.sh`, copy the printed callback domain and redirect URI into your OAuth apps:

### Strava OAuth Setup
1. Open [strava.com/settings/api](https://www.strava.com/settings/api).
2. Set **Authorization Callback Domain** to your deployed Cloud Run host (e.g. `my-app-123456.us-central1.run.app`, or `127.0.0.1` for local dev).
3. Put your Client ID and Client Secret in `env.py` (local) or Secret Manager (Cloud Run).

### Google Health API (Fitbit) OAuth Setup
> You can host the OAuth Client in the same GCP project or a separate GCP project — and still authorize your **personal Gmail (Fitbit)** account as long as it is listed under **Test Users**.

1. Enable **Google Health API** (`health.googleapis.com`) in Google Cloud Console.
2. Open **Google Auth Platform → Audience**:
   - Choose **External** and keep Publishing status in **Testing** (free, no Google verification needed for personal use).
   - Under **Test users**, add the personal Gmail address linked to your Fitbit account.
3. Open **Google Auth Platform → Data Access → Add or remove scopes** and add these 4 read-only scopes:
   - `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly`
   - `https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly`
   - `https://www.googleapis.com/auth/googlehealth.sleep.readonly`
   - `https://www.googleapis.com/auth/googlehealth.nutrition.readonly`
4. Open **Google Auth Platform → Clients → Create client → Web application**:
   - Under **Authorized redirect URIs**, add:
     - `http://127.0.0.1:8080/api/google-health/callback` *(local dev)*
     - `https://<YOUR_CLOUD_RUN_URL>/api/google-health/callback` *(printed by `deploy.sh`)*
5. Save the Client ID & Secret in `env.py` (local) or Secret Manager (Cloud Run).

---

## 4. Customizing the Training Plan

Edit [static/program_data.js](static/program_data.js) to customize race dates, weekly mileage targets, gym templates, pace zones, or rules. Every checklist item just needs a unique `id` matching `^[a-zA-Z0-9_-]{1,64}$`.

---

## Security & Architecture Notes
- **Server-Side OAuth BFF**: Strava and Google Health access/refresh tokens never leave the server and are never exposed to browser JavaScript or `localStorage`.
- **Hardened HTTP**: Strict `Content-Security-Policy` (`default-src 'self'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, HMAC-signed `HttpOnly` session cookies (`__Host-` over HTTPS), Synchronizer CSRF tokens on all `POST` endpoints, per-IP rate limiting, TLS 1.2+ verified outbound calls, and redacted OAuth query parameters in logs.
- **Safe Frontend DOM**: Strictly uses `document.createElement`, `document.createElementNS`, `textContent`, and `replaceChildren` across all views and SVG charts.
- **Persistence**: Local SQLite (`WAL` mode) synced automatically to `state_backup.json` on the mounted Cloud Storage volume (`/app/storage`) so checkmarks, notes, day swaps, Strava runs, and Fitbit telemetry survive Cloud Run restarts.
