# Half Marathon 24Jan2027 Run — 8-Week Training Tracker

A mobile-first, coach-built web app tailored for your **first 21.1 km Half Marathon on Sunday, 24 January 2027**.

## Personalized Coaching Plan (Nov 30, 2026 – Jan 24, 2027)
Calibrated to your Strava baseline (`7.9 km/week` recent average, `189 m` elevation/wk, `26:02` 5K PR, `1:23:14` 10K PR, `296.4 km` all-time):

- **Weekly Structure**:
  - **Monday**: Gym 1 — Lower Body & Core Strength
  - **Tuesday**: Run 1 — Zone 2 Easy Run (`7:15–8:15/km`, HR `130–148 bpm`)
  - **Wednesday**: Full Rest & Recovery
  - **Thursday**: Run 2 — Tempo / Quality Run (`6:15–6:45/km` Tempo or HM Pace)
  - **Friday**: Gym 2 — Upper Body & Runner Stability
  - **Saturday**: Flex Day — Cricket Match **OR** Zone 2 Easy Run
  - **Sunday**: Run 3 — Long Distance Run (`8 → 10 → 12 → 10 → 14 → 16.5 → 11 → 21.1 km`)
- **Smart Interactive Features**:
  - Live **Race Day Countdown** pill and 8-week **Mileage Ramp Bar Chart**.
  - One-tap **Swap Day** within any week (great for swapping Saturday Cricket & Sunday Long Run).
  - Smart **Cricket OR Zone 2 Run** choice handling (completing either marks Saturday 100% done).
  - Full **Strava Baseline & PRs** card + **Race-Day Pacing & Fueling Guide**.
  - Dark & Light theme toggle, instant `localStorage` + SQLite auto-sync, and JSON export/import.

## Run Locally
```bash
python3 server.py
```
Then open `http://127.0.0.1:8080` in your browser.

## Deploy to Google Cloud Run
```bash
chmod +x deploy.sh
./deploy.sh
```
