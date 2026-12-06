# Target Half Marathon — 7-Week Training Tracker

A mobile-first training tracker built for your **21.1 km Half Marathon on Sunday, 24 January 2027** (`Dec 7, 2026 – Jan 24, 2027`).

## 7-Week Training Plan Overview
- **Weekly Structure**:
  - **Monday**: Gym A — Upper Body & Core (`3 × 8–12`, ~45 min, light on legs)
  - **Tuesday**: Easy Run (`8:45–9:30/km`, conversational)
  - **Wednesday**: Gym B — Legs (`3 × 8–10`, controlled, stopping 2 reps short of failure)
  - **Thursday**: Easy Run (`8:45–9:30/km`; Week 7: `3 km + 4 strides`)
  - **Friday**: Full Rest
  - **Saturday**: Gym C — Light Full Body & Mobility (`30–40 min`, band/bodyweight, no heavy legs; Week 7: Rest or 15-min walk, skip Gym C)
  - **Sunday**: Long Run (`8 → 10 → 12 → 10 → 14 → 16 → Race: 21.1 km`; 30–60s/km slower than easy; practise fuelling every 5 km from Week 5)
- **Built-In Features**:
  - Live **Race Day Countdown**, 7-week **Mileage Ramp Bar Chart**, and **Print Calendar** layout.
  - One-tap **Swap Day** within any week.
  - Automatic Week 4 recovery scaling (`2 sets`) and Week 7 taper scaling (`½ volume` on Gym A/B, skip Gym C).
  - Dark & Light theme toggle, instant `localStorage` + SQLite + Cloud Storage snapshot auto-sync, and JSON export/import.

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
