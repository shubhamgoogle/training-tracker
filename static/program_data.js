/**
 * Half Marathon 24Jan2027 Run — 8-Week Personalized Training Plan
 * First 21.1 km Half Marathon • Sunday, 24 January 2027
 * Built from Athlete Strava Baseline (7.9 km/wk recent, 5K PR 26:02, 10K PR 1:23:14)
 */

window.PROGRAM_DATA = (function () {
  const META = {
    title: "Half Marathon 24Jan2027 Run",
    shortTitle: "HM 24Jan2027",
    subtitle: "First 21.1 km Half Marathon • Sunday, 24 Jan 2027 • 8-Week Coach Plan",
    raceDate: "2027-01-24",
    startDate: "2026-11-30",
    totalWeeks: 8,
    objective:
      "Take you safely from a 7.9 km/week base (2 runs/week) to a strong, injury-free first 21.1 km Half Marathon finish on Sunday, 24 January 2027. Leverages your natural speed (26:02 5K, 5:23 mile) while systematically building Zone 2 aerobic durability, controlled tempo stamina, and runner-specific gym strength.",
    whyStructure:
      "You get 3 core runs per week (Zone 2 Easy, Tempo/Quality, and Long Distance Run), 2 targeted gym sessions (Lower + Core on Monday, Upper + Stability on Friday), 1 flexible weekend day (Cricket Match OR extra Zone 2 Run), and 1 protected full rest day on Wednesday. Hard lower-body gym work is separated from Tempo and Long Run days so your legs recover and adapt.",
    baseline:
      "Last 4 weeks: 2 activities/week, 7.9 km/week avg, 1h 21m/week, 189 m elevation gain/week. All-time: 56 activities, 296.4 km, 42h 50m, 1,387 m elevation gain. PRs: 400m (51s), 1/2 mi (2:32), 1K (3:08), 1 mi (5:23), 2 mi (15:04), 5K (26:02), 10K (1:23:14). You have strong speed reserve; our #1 priority for the next 8 weeks is aerobic volume and staying injury-free.",
    strengthPrinciple:
      "Two focused gym sessions per week protect your knees, calves, hips, and hamstrings as weekly mileage climbs from 16 km to 30 km, while maintaining upper-body strength and cricket explosiveness. Lower-body lifting stays controlled so it supports—never sabotages—your running.",
    strengthEffort:
      "Keep 2–3 reps in reserve (RIR) on all sets. Never train lower body to failure. If you play a hard cricket match on Saturday, keep Sunday's long run strictly conversational Zone 2 (or run-walk 9 min / 1 min)."
  };

  // Athlete Strava Profile & Best Efforts
  const ATHLETE_PROFILE = {
    recent4Weeks: [
      { label: "Activities / Wk", value: "2" },
      { label: "Avg Distance / Wk", value: "7.9 km" },
      { label: "Avg Time / Wk", value: "1h 21m" },
      { label: "Elev Gain / Wk", value: "189 m" }
    ],
    allTime: [
      { label: "Activities", value: "56" },
      { label: "Total Distance", value: "296.4 km" },
      { label: "Total Time", value: "42h 50m" },
      { label: "Total Elevation", value: "1,387 m" }
    ],
    prs: [
      { dist: "400m", time: "51s", url: "https://www.strava.com/activities/20688303397/best-efforts" },
      { dist: "1/2 mile", time: "2:32", url: "https://www.strava.com/activities/18906695995/best-efforts" },
      { dist: "1K", time: "3:08", url: "https://www.strava.com/activities/18906695995/best-efforts" },
      { dist: "1 mile", time: "5:23", url: "https://www.strava.com/activities/20257203118/best-efforts" },
      { dist: "2 mile", time: "15:04", url: "https://www.strava.com/activities/18906695995/best-efforts" },
      { dist: "5K", time: "26:02", url: "https://www.strava.com/activities/18906695995/best-efforts" },
      { dist: "10K", time: "1:23:14", url: "https://www.strava.com/activities/19858218981/best-efforts" }
    ]
  };

  // Section 1: Weekly Structure (2 Gym, 3 Run, 1 Cricket/Run Flex, 1 Rest)
  const WEEKLY_STRUCTURE = [
    {
      day: "Monday",
      training: "Gym 1 — Lower Body & Core",
      time: "55–70 min",
      purpose: "Runner leg durability (quads, hamstrings, calves, core); stop 2–3 reps before failure",
      type: "strength"
    },
    {
      day: "Tuesday",
      training: "Run 1 — Zone 2 Easy Run",
      time: "35–55 min",
      purpose: "Pure aerobic base building; conversational pace (7:15–8:15/km, HR 130–148 bpm)",
      type: "zone2"
    },
    {
      day: "Wednesday",
      training: "Full Rest & Recovery",
      time: "Rest Day",
      purpose: "Complete recovery buffer between Zone 2 and Tempo; sleep 7.5+ hrs & hydrate",
      type: "rest"
    },
    {
      day: "Thursday",
      training: "Run 2 — Tempo / Quality Run",
      time: "40–55 min",
      purpose: "Lactate threshold & race-pace stamina (6:15–6:45/km Tempo or HM effort)",
      type: "tempo"
    },
    {
      day: "Friday",
      training: "Gym 2 — Upper Body & Runner Stability",
      time: "55–65 min",
      purpose: "Upper body strength + glute/hip/ankle stability; keeps legs fresh for weekend",
      type: "strength"
    },
    {
      day: "Saturday",
      training: "Flex — Cricket Match OR Zone 2 Run",
      time: "35–120+ min",
      purpose: "Play your cricket match OR log an easy 3.5–4.5 km Zone 2 shakeout (never both hard)",
      type: "flex"
    },
    {
      day: "Sunday",
      training: "Run 3 — Long Distance Run",
      time: "55–130 min",
      purpose: "Key endurance builder: progresses 8 → 10 → 12 → 10 → 14 → 16.5 → 11 → 21.1 km",
      type: "long"
    }
  ];

  // Section 3: Running Pace & Heart-Rate Guide (Calibrated to 5K 26:02 & 10K 1:23:14)
  const PACE_GUIDE = [
    {
      type: "Zone 2 Easy",
      pace: "7:15–8:15 /km",
      hrRpe: "130–148 bpm • RPE 3–4",
      rule: "Full conversational sentences. Slow down on hills (you average ~189m elev/wk) so HR stays in Zone 2."
    },
    {
      type: "Long Run",
      pace: "7:30–8:30 /km",
      hrRpe: "130–150 bpm • RPE 4–5",
      rule: "Start slower than you want. Time on feet matters more than speed; brief 60s walk breaks at water stops are great."
    },
    {
      type: "HM Goal Effort",
      pace: "6:50–7:25 /km",
      hrRpe: "152–164 bpm • RPE 6",
      rule: "Target 2:24–2:36 first Half Marathon finish. Practiced in Weeks 6–7 so race pace feels automatic."
    },
    {
      type: "Tempo / Threshold",
      pace: "6:15–6:45 /km",
      hrRpe: "162–172 bpm • RPE 7",
      rule: "Comfortably hard—you can speak 3–4 words at a time. Never turn Tempo into a 5K race."
    },
    {
      type: "Strides",
      pace: "20 sec smooth fast",
      hrRpe: "85% effort • Full rest",
      rule: "Tall posture, quick cadence, relaxed shoulders; walk/jog 60s between each stride."
    }
  ];

  // Coach's Race-Day Strategy & Fueling Guide
  const RACE_STRATEGY = [
    {
      phase: "Km 0–5 (Patience)",
      target: "7:30–7:50 /km",
      tip: "Adrenaline will tempt you to go out at 5:30/km (your 5K speed). Hold back deliberately—banking energy early wins the last 6 km."
    },
    {
      phase: "Km 5–15 (Cruise)",
      target: "7:05–7:30 /km",
      tip: "Lock into smooth rhythm. Take water/electrolytes at every aid station and fuel at 45 min and 90 min (gel, dates, or sports drink)."
    },
    {
      phase: "Km 15–21.1 (Finish Strong)",
      target: "Best Sustainable Effort",
      tip: "Break the last 6 km into 2 km mental checkpoints. Shorten your stride on fatigue, pump your arms, and soak in your first 21.1 km finish!"
    },
    {
      phase: "Cricket-to-Long-Run Rule",
      target: "Smart Load Management",
      tip: "If Saturday is an intense cricket match, swap to 9 min easy jog / 1 min walk on Sunday's long run—or use the Swap Day button to move Long Run to Saturday and Cricket to Sunday."
    }
  ];

  // Section 4: Detailed Strength Plan Templates (2 Gym Days / Week)
  const STRENGTH_TEMPLATES = {
    mondayLower: {
      title: "Monday — Gym 1: Lower Body & Core",
      subtitle: "Build knee, hip & calf resilience for 21.1 km. Keep 2–3 reps in reserve.",
      exercises: [
        { key: "squat", name: "Goblet / Barbell Squat or Leg Press", setsReps: "3×6–8", category: "Lower Body" },
        { key: "rdl", name: "Romanian Deadlift (Hamstrings/Glutes)", setsReps: "3×8–10", category: "Lower Body" },
        { key: "bss", name: "Bulgarian Split Squat (Single-Leg Stability)", setsReps: "2×8–10/leg", category: "Lower Body" },
        { key: "calf_raise", name: "Standing + Seated Calf Raise", setsReps: "3×12–15", category: "Calves / Achilles" },
        { key: "leg_curl", name: "Hamstring Curl / Glute Bridge", setsReps: "2×10–12", category: "Posterior Chain" },
        { key: "core_mon", name: "Plank + Dead Bug Core Circuit", setsReps: "3×45s", category: "Core" }
      ]
    },
    fridayUpperStability: {
      title: "Friday — Gym 2: Upper Body & Runner Stability",
      subtitle: "Maintain upper-body & cricket strength while keeping legs fresh for the weekend.",
      exercises: [
        { key: "bench", name: "Bench Press / Incline DB Press", setsReps: "3×8–10", category: "Upper Push" },
        { key: "lat_pd", name: "Lat Pulldown / Pull-Ups", setsReps: "3×8–12", category: "Upper Pull" },
        { key: "seated_row", name: "Seated Cable / DB Row", setsReps: "3×8–12", category: "Upper Pull" },
        { key: "ohp", name: "Overhead Shoulder Press", setsReps: "2×8–10", category: "Shoulders" },
        { key: "arms", name: "Biceps Curl + Triceps Pushdown", setsReps: "2×10–12 each", category: "Arms" },
        { key: "hip_stab", name: "Banded Clamshells + Single-Leg Balance", setsReps: "2×15/side", category: "Runner Stability" },
        { key: "core_fri", name: "Pallof Press / Side Plank", setsReps: "3×30–40s/side", category: "Core" }
      ]
    }
  };

  // Section 5: Strength & Running Phase Periodization (8 Weeks)
  const STRENGTH_PHASES = [
    {
      period: "Weeks 1–3 • Base & Rhythm",
      weeks: [1, 2, 3],
      gym: "2 sessions/wk (100% volume)",
      goal: "Lock in 3 weekly runs + 2 gym days; ramp long run smoothly from 8 km to 12 km.",
      volumeBadge: "Base Build (100% Gym Volume)"
    },
    {
      period: "Week 4 • Cutback & Absorb",
      weeks: [4],
      gym: "2 sessions (~20% less volume)",
      goal: "Scheduled deload week so tendons, joints, and aerobic engine absorb Weeks 1–3.",
      volumeBadge: "Cutback Week (~20% Less Volume)"
    },
    {
      period: "Weeks 5–6 • Peak Endurance",
      weeks: [5, 6],
      gym: "2 sessions (~25% less leg sets)",
      goal: "Peak long runs (14 km & 16.5 km) + race-pace fueling rehearsal; keep gym snappy.",
      volumeBadge: "Peak Endurance (~25% Lighter Legs)"
    },
    {
      period: "Week 7 • Taper Begins",
      weeks: [7],
      gym: "2 light sessions (~40% less)",
      goal: "Drop running volume ~30% and trim gym sets so fatigue clears while fitness stays sharp.",
      volumeBadge: "Taper Week (~40% Less Volume)"
    },
    {
      period: "Week 8 • Race Week (Jan 24)",
      weeks: [8],
      gym: "Mobility & light activation only",
      goal: "Zero heavy lifting. Hydrate, carb-load, sleep well, and conquer your first 21.1 km!",
      volumeBadge: "RACE WEEK • Arrive 100% Fresh"
    }
  ];

  // Raw 8-Week Calendar Definition (Nov 30, 2026 – Jan 24, 2027)
  const RAW_WEEKS = [
    {
      week: 1,
      dates: "Nov 30 – Dec 6",
      startDate: "2026-11-30",
      runKm: 16,
      runKmDisplay: "16 km (+Sat flex)",
      mon: "Gym: Lower + Core",
      tue: "4 km Zone 2",
      tueKm: 4,
      wed: "REST",
      thu: "4 km Easy + 4×20s Strides",
      thuKm: 4,
      thuType: "strides",
      thuDetail: "4 km comfortable Zone 2 run (7:15–8:15/km) + 4×20 sec smooth, fast strides with 60s walk recovery.",
      fri: "Gym: Upper + Stability",
      sat: "Cricket OR 3.5 km Z2",
      satKm: 3.5,
      sun: "8 km Long Run",
      sunKm: 8,
      sunDetail: "First long run of the block! Keep pace relaxed (7:30–8:30/km, Zone 2 HR). Finish feeling like you could do 2 km more."
    },
    {
      week: 2,
      dates: "Dec 7 – Dec 13",
      startDate: "2026-12-07",
      runKm: 20,
      runKmDisplay: "20 km (+Sat flex)",
      mon: "Gym: Lower + Core",
      tue: "5 km Zone 2",
      tueKm: 5,
      wed: "REST",
      thu: "5 km: 2 km Tempo",
      thuKm: 5,
      thuType: "tempo",
      thuDetail: "1.5 km easy warm-up + 2 km steady Tempo @ 6:25–6:45/km (RPE 7/10, controlled hard) + 1.5 km easy cool-down.",
      fri: "Gym: Upper + Stability",
      sat: "Cricket OR 4 km Z2",
      satKm: 4,
      sun: "10 km Long Run",
      sunKm: 10,
      sunDetail: "Match your 10K distance at relaxed Zone 2 effort (7:30–8:30/km). Carry water and stay conversational."
    },
    {
      week: 3,
      dates: "Dec 14 – Dec 20",
      startDate: "2026-12-14",
      runKm: 23.5,
      runKmDisplay: "23.5 km (+Sat flex)",
      mon: "Gym: Lower + Core",
      tue: "5.5 km Zone 2",
      tueKm: 5.5,
      wed: "REST",
      thu: "6 km: 2×1.5 km Tempo",
      thuKm: 6,
      thuType: "intervals",
      thuDetail: "1.5 km easy warm-up + 2×1.5 km @ 6:20–6:40/km (2 min easy jog recovery between reps) + 1.5 km easy cool-down.",
      fri: "Gym: Upper + Stability",
      sat: "Cricket OR 4 km Z2",
      satKm: 4,
      sun: "12 km Long Run (New PR!)",
      sunKm: 12,
      sunDetail: "New distance milestone! Run first 6 km super easy (7:45–8:30/km), stay hydrated, and take a 60s walk break at km 6 & 9 if needed."
    },
    {
      week: 4,
      dates: "Dec 21 – Dec 27",
      startDate: "2026-12-21",
      runKm: 19.5,
      runKmDisplay: "19.5 km (Cutback)",
      mon: "Gym: Lower (-20%)",
      tue: "4.5 km Zone 2",
      tueKm: 4.5,
      wed: "REST",
      thu: "5 km Easy + 6×20s Strides",
      thuKm: 5,
      thuType: "strides",
      thuDetail: "Recovery quality session: 5 km relaxed Zone 2 + 6×20 sec crisp, relaxed strides (full 60s walk recovery).",
      fri: "Gym: Upper (-20%)",
      sat: "Cricket OR 3.5 km Z2",
      satKm: 3.5,
      sun: "10 km Cutback Long Run",
      sunKm: 10,
      sunDetail: "Absorption week long run. Enjoy how much easier 10 km feels compared to Week 2! Strictly Zone 2."
    },
    {
      week: 5,
      dates: "Dec 28 – Jan 3",
      startDate: "2026-12-28",
      runKm: 26.5,
      runKmDisplay: "26.5 km (+Sat flex)",
      mon: "Gym: Lower (-25% legs)",
      tue: "6 km Zone 2",
      tueKm: 6,
      wed: "REST",
      thu: "6.5 km: 3.5 km Tempo",
      thuKm: 6.5,
      thuType: "tempo",
      thuDetail: "1.5 km easy warm-up + 3.5 km continuous Tempo @ 6:20–6:35/km (RPE 7/10, smooth rhythm) + 1.5 km cool-down.",
      fri: "Gym: Upper + Stability",
      sat: "Cricket OR 4.5 km Z2",
      satKm: 4.5,
      sun: "14 km Long Run + Fuel Test",
      sunKm: 14,
      sunDetail: "Fueling rehearsal! Take 1 gel / carb-electrolyte sip at 45 min. Keep first half conservative (7:45–8:30/km) and finish steady."
    },
    {
      week: 6,
      dates: "Jan 4 – Jan 10",
      startDate: "2027-01-04",
      runKm: 30,
      runKmDisplay: "30 km (Peak Week)",
      mon: "Gym: Lower (-25% legs)",
      tue: "6.5 km Zone 2",
      tueKm: 6.5,
      wed: "REST",
      thu: "7 km: 4 km HM Pace",
      thuKm: 7,
      thuType: "hm_effort",
      thuDetail: "1.5 km easy warm-up + 4 km at Goal Half Marathon Effort (6:50–7:20/km, RPE 6/10) + 1.5 km cool-down. Lock in race rhythm.",
      fri: "Gym: Upper (Light Legs)",
      sat: "Light Cricket OR 4 km Z2",
      satKm: 4,
      sun: "16.5 km PEAK Long Run",
      sunKm: 16.5,
      sunDetail: "Full Race-Day Dress Rehearsal! Wear your race shoes & kit, eat race-day breakfast 2 hrs before, fuel at 45 min & 90 min. Finishing 16.5 km proves you are ready for 21.1 km!"
    },
    {
      week: 7,
      dates: "Jan 11 – Jan 17",
      startDate: "2027-01-11",
      runKm: 21.5,
      runKmDisplay: "21.5 km (Taper)",
      mon: "Gym: Light Lower (-40%)",
      tue: "5 km Zone 2",
      tueKm: 5,
      wed: "REST",
      thu: "5.5 km: 2.5 km HM Tune-Up",
      thuKm: 5.5,
      thuType: "hm_effort",
      thuDetail: "1.5 km easy warm-up + 2.5 km @ Goal HM Effort (6:50–7:15/km) + 1.5 km easy cool-down. Crisp, controlled, zero strain.",
      fri: "Gym: Light Upper + Mobility",
      sat: "Light Cricket OR 3.5 km Z2",
      satKm: 3.5,
      sun: "11 km Taper Long Run",
      sunKm: 11,
      sunDetail: "Controlled taper long run. Legs will start feeling springy—resist the urge to race it. Stay smooth in Zone 2."
    },
    {
      week: 8,
      dates: "Jan 18 – Jan 24",
      startDate: "2027-01-18",
      runKm: 28.1,
      runKmDisplay: "28.1 km (RACE WEEK)",
      mon: "Mobility & Activation",
      tue: "4 km Easy + 4×20s Strides",
      tueKm: 4,
      wed: "REST + Hydrate",
      thu: "3 km Easy + 1 km HM Pace",
      thuKm: 4,
      thuType: "race_sharpener",
      thuDetail: "Final race-week sharpener: 2 km easy + 1 km at Goal HM Pace (7:00–7:20/km) + 1 km easy jog. Feel light and snappy!",
      fri: "Light Mobility (20 min)",
      sat: "20m Shakeout OR Rest",
      satKm: 2,
      sun: "RACE DAY: 21.1 km HM!",
      sunKm: 21.1,
      sunDetail: "Half Marathon 24Jan2027 Run — 21.1 km! Start conservative, fuel at 45 & 90 min, smile through the finish!"
    }
  ];

  function addDays(isoDate, offsetDays) {
    const parts = isoDate.split("-").map(Number);
    const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + offsetDays));
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatShortDate(isoDate) {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const parts = isoDate.split("-").map(Number);
    return `${months[parts[1] - 1]} ${parts[2]}`;
  }

  function getPhaseForWeek(weekNum) {
    return STRENGTH_PHASES.find((p) => p.weeks.includes(weekNum)) || STRENGTH_PHASES[0];
  }

  function getStrengthModifierNote(weekNum, label) {
    if (weekNum === 4) {
      return "Cutback Week: Drop ~1 set per exercise (~20% less volume) for recovery.";
    }
    if (weekNum === 5 || weekNum === 6) {
      return "Peak Endurance Phase: Reduce lower-body volume ~25% (2 working sets); keep weights crisp, zero soreness.";
    }
    if (weekNum === 7) {
      return "Taper Week: Light maintenance (~40% less volume, 2 light sets). Leave feeling energized, not fatigued.";
    }
    if (weekNum === 8) {
      return "Race Week: Mobility & gentle activation only. No heavy lifting—arrive 100% fresh.";
    }
    return `Base Phase (${label}): Normal productive volume; stop 2–3 reps before failure.`;
  }

  function buildWeeks() {
    const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const shortDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

    return RAW_WEEKS.map((rw) => {
      const phase = getPhaseForWeek(rw.week);
      const wId = `w${rw.week}`;
      const days = [];

      // 1. MONDAY — GYM 1: LOWER BODY & CORE (or Race-Week Activation)
      const monDate = addDays(rw.startDate, 0);
      const monId = `${wId}-d1`;
      const monItems = [];
      if (rw.week === 8) {
        monItems.push(
          {
            id: `${monId}-act-mobility`,
            name: "Dynamic Hip, Ankle & Hamstring Mobility",
            type: "mobility",
            recommended: "15–20 min gentle flow",
            detail: "Open hips and calves without creating any muscle soreness."
          },
          {
            id: `${monId}-act-glutes`,
            name: "Light Glute Bridges & Banded Walks",
            type: "strength",
            recommended: "2×12 light activation",
            detail: "Wake up glutes for race week—zero heavy lower-body fatigue."
          },
          {
            id: `${monId}-act-core`,
            name: "Light Plank & Dead Bug",
            type: "strength",
            recommended: "2×30 sec",
            detail: "Gentle core engagement."
          }
        );
      } else {
        const modNote = getStrengthModifierNote(rw.week, rw.mon);
        STRENGTH_TEMPLATES.mondayLower.exercises.forEach((ex) => {
          monItems.push({
            id: `${monId}-${ex.key}`,
            name: ex.name,
            type: "strength",
            recommended: `Recommended: ${ex.setsReps}`,
            detail: modNote
          });
        });
      }
      days.push({
        id: monId,
        week: rw.week,
        dayIndex: 1,
        dayName: dayNames[0],
        shortDay: shortDays[0],
        isoDate: monDate,
        displayDate: formatShortDate(monDate),
        calendarLabel: rw.mon,
        title: rw.week === 8 ? "Race-Week Mobility & Activation" : `Gym 1: Lower Body & Core`,
        duration: rw.week === 8 ? "25–30 min" : "55–70 min",
        purpose: rw.week === 8 ? "No heavy lifting; arrive fresh" : "Runner leg durability; keep 2–3 RIR",
        category: rw.week === 8 ? "mobility" : "strength",
        items: monItems
      });

      // 2. TUESDAY — RUN 1: ZONE 2 EASY RUN
      const tueDate = addDays(rw.startDate, 1);
      const tueId = `${wId}-d2`;
      const tueItems = [
        {
          id: `${tueId}-z2-run`,
          name: `Zone 2 Easy Run — ${rw.tueKm} km`,
          type: "run",
          km: rw.tueKm,
          recommended: "Pace: 7:15–8:15/km • HR: 130–148 bpm",
          detail: "Pure aerobic base work. Keep breathing conversational; slow down on hills to protect Zone 2."
        }
      ];
      if (rw.week === 8) {
        tueItems.push({
          id: `${tueId}-strides`,
          name: "Race-Week Strides — 4×20 sec",
          type: "run_drill",
          recommended: "4×20s smooth fast + 60s walk",
          detail: "Keep neuromuscular snap without accumulating fatigue."
        });
      } else {
        tueItems.push({
          id: `${tueId}-cooldown`,
          name: "Post-Run Calf & Hip Flexor Stretch",
          type: "mobility",
          optional: true,
          recommended: "Optional 8–10 min stretch",
          detail: "Speeds recovery before Thursday's Tempo run."
        });
      }
      days.push({
        id: tueId,
        week: rw.week,
        dayIndex: 2,
        dayName: dayNames[1],
        shortDay: shortDays[1],
        isoDate: tueDate,
        displayDate: formatShortDate(tueDate),
        calendarLabel: rw.tue,
        title: rw.week === 8 ? "4 km Shakeout + 4×20s Strides" : `Zone 2 Easy Run (${rw.tueKm} km)`,
        duration: rw.week === 8 ? "35–40 min" : "35–55 min",
        purpose: "Conversational aerobic engine builder",
        category: "run",
        items: tueItems
      });

      // 3. WEDNESDAY — FULL REST & RECOVERY
      const wedDate = addDays(rw.startDate, 2);
      const wedId = `${wId}-d3`;
      days.push({
        id: wedId,
        week: rw.week,
        dayIndex: 3,
        dayName: dayNames[2],
        shortDay: shortDays[2],
        isoDate: wedDate,
        displayDate: formatShortDate(wedDate),
        calendarLabel: rw.wed,
        title: rw.week === 8 ? "Full Rest & Race Hydration" : "Full Rest & Recovery Day",
        duration: "Rest Day",
        purpose: "Protected recovery buffer before Tempo day",
        category: "rest",
        items: [
          {
            id: `${wedId}-rest`,
            name: "Full Rest Day Completed",
            type: "rest",
            recommended: "Sleep 7.5+ hrs • Hydrate • High Protein",
            detail: "Adaptation happens during rest—protect this day so Thursday's Tempo feels sharp."
          },
          {
            id: `${wedId}-walk-opt`,
            name: "Light Walk / Foam Rolling (Optional)",
            type: "mobility",
            optional: true,
            recommended: "Optional 15–20 min easy walk",
            detail: "Gentle blood flow if legs feel stiff."
          }
        ]
      });

      // 4. THURSDAY — RUN 2: TEMPO / QUALITY RUN
      const thuDate = addDays(rw.startDate, 3);
      const thuId = `${wId}-d4`;
      const thuItems = [];
      if (rw.thuType === "strides") {
        const strideCount = rw.week === 4 ? "6×20 sec" : "4×20 sec";
        thuItems.push(
          {
            id: `${thuId}-run`,
            name: `Zone 2 Easy Run — ${rw.thuKm} km`,
            type: "run",
            km: rw.thuKm,
            recommended: "Pace: 7:15–8:15/km • HR: 130–148 bpm",
            detail: "Relaxed aerobic run before strides."
          },
          {
            id: `${thuId}-strides`,
            name: `Form Strides — ${strideCount}`,
            type: "run_drill",
            recommended: `${strideCount} fast & relaxed • 60s walk rest`,
            detail: "Tap into your natural 5K speed smoothly without straining."
          }
        );
      } else {
        let paceBadge = "Tempo: 6:15–6:45/km • RPE 7/10";
        if (rw.thuType === "hm_effort") {
          paceBadge = "HM Goal Pace: 6:50–7:20/km • RPE 6/10";
        } else if (rw.thuType === "intervals") {
          paceBadge = "Cruise Intervals: 6:20–6:40/km • 2m jog rest";
        } else if (rw.thuType === "race_sharpener") {
          paceBadge = "Sharpener: 1 km @ 7:00–7:20/km • Stay Fresh";
        }
        thuItems.push({
          id: `${thuId}-tempo-run`,
          name: `Tempo / Quality Run — ${rw.thu}`,
          type: "run",
          km: rw.thuKm,
          recommended: paceBadge,
          detail: rw.thuDetail
        });
      }
      days.push({
        id: thuId,
        week: rw.week,
        dayIndex: 4,
        dayName: dayNames[3],
        shortDay: shortDays[3],
        isoDate: thuDate,
        displayDate: formatShortDate(thuDate),
        calendarLabel: rw.thu,
        title: `Tempo / Quality (${rw.thu})`,
        duration: rw.week === 8 ? "30–35 min" : "40–55 min",
        purpose: "Build lactate threshold & Half Marathon cruise speed",
        category: "run",
        items: thuItems
      });

      // 5. FRIDAY — GYM 2: UPPER BODY & RUNNER STABILITY
      const friDate = addDays(rw.startDate, 4);
      const friId = `${wId}-d5`;
      const friItems = [];
      if (rw.week === 8) {
        friItems.push({
          id: `${friId}-mobility`,
          name: "Race-Week Gentle Mobility & Foam Roll",
          type: "mobility",
          recommended: "20 min full-body stretch & calm breathing",
          detail: "No gym weights today. Focus on carb-rich meals, electrolytes, and early sleep."
        });
      } else {
        const friModNote = getStrengthModifierNote(rw.week, rw.fri);
        STRENGTH_TEMPLATES.fridayUpperStability.exercises.forEach((ex) => {
          friItems.push({
            id: `${friId}-${ex.key}`,
            name: ex.name,
            type: "strength",
            recommended: `Recommended: ${ex.setsReps}`,
            detail: `${friModNote} Keeps legs fresh for weekend cricket & long run.`
          });
        });
      }
      days.push({
        id: friId,
        week: rw.week,
        dayIndex: 5,
        dayName: dayNames[4],
        shortDay: shortDays[4],
        isoDate: friDate,
        displayDate: formatShortDate(friDate),
        calendarLabel: rw.fri,
        title: rw.week === 8 ? "Race-Week Gentle Mobility" : "Gym 2: Upper Body & Stability",
        duration: rw.week === 8 ? "20 min" : "55–65 min",
        purpose: rw.week === 8 ? "Stay loose and fresh for Sunday" : "Upper strength + hip/core stability; protect weekend legs",
        category: rw.week === 8 ? "mobility" : "strength",
        items: friItems
      });

      // 6. SATURDAY — FLEX DAY: CRICKET MATCH OR ZONE 2 EASY RUN
      const satDate = addDays(rw.startDate, 5);
      const satId = `${wId}-d6`;
      const satItems = [];
      if (rw.week === 8) {
        satItems.push(
          {
            id: `${satId}-shakeout`,
            name: "Option A: 20 min Shakeout Jog / Walk (~2 km)",
            type: "run",
            km: 2,
            altGroup: "sat-choice",
            recommended: "Very easy 20 min jog/walk • Keep HR < 135 bpm",
            detail: "Completing either Option A or Option B marks Saturday 100% done!"
          },
          {
            id: `${satId}-rest`,
            name: "Option B: Complete Pre-Race Rest & Kit Prep",
            type: "rest",
            altGroup: "sat-choice",
            recommended: "Lay out shoes, bib, watch, gels • Early dinner & sleep",
            detail: "Completing either Option A or Option B marks Saturday 100% done!"
          }
        );
      } else {
        satItems.push(
          {
            id: `${satId}-cricket`,
            name: "Option A: Cricket Match",
            type: "cricket",
            altGroup: "sat-choice",
            recommended: "Match play • Hydrate well & stretch calves after",
            detail: "Completing Cricket OR the Easy Run completes Saturday! If the match is intense, keep Sunday's long run extra easy."
          },
          {
            id: `${satId}-z2-run`,
            name: `Option B: Zone 2 Easy Run — ${rw.satKm} km`,
            type: "run",
            km: rw.satKm,
            altGroup: "sat-choice",
            recommended: "Pace: 7:30–8:30/km • HR: 130–145 bpm",
            detail: "Easy bonus aerobic volume if you don't have a cricket match. (Completing either option completes Saturday!)"
          }
        );
      }
      days.push({
        id: satId,
        week: rw.week,
        dayIndex: 6,
        dayName: dayNames[5],
        shortDay: shortDays[5],
        isoDate: satDate,
        displayDate: formatShortDate(satDate),
        calendarLabel: rw.sat,
        title: rw.week === 8 ? "Pre-Race Shakeout OR Rest" : `Cricket Match OR ${rw.satKm} km Easy Run`,
        duration: rw.week === 8 ? "20 min or Rest" : "35–120+ min",
        purpose: rw.week === 8 ? "Prep race gear & rest legs" : "Flex day: pick Cricket OR Zone 2 Easy Run",
        category: "flex",
        items: satItems
      });

      // 7. SUNDAY — RUN 3: LONG DISTANCE RUN (or RACE DAY!)
      const sunDate = addDays(rw.startDate, 6);
      const sunId = `${wId}-d7`;
      const sunItems = [];
      if (rw.week === 8) {
        sunItems.push({
          id: `${sunId}-race`,
          name: "RACE DAY — Half Marathon 24Jan2027 Run (21.1 km)",
          type: "race",
          km: 21.1,
          recommended: "Sunday, 24 Jan 2027 • Target: 7:00–7:35/km (2:28–2:40)",
          detail: "Your first 21.1 km Half Marathon! Start calm (first 5 km easy), fuel at 45 & 90 min, and finish strong!"
        });
      } else {
        sunItems.push({
          id: `${sunId}-long-run`,
          name: `Long Distance Run — ${rw.sunKm} km`,
          type: "run",
          km: rw.sunKm,
          recommended: "Pace: 7:30–8:30/km • HR: 130–150 bpm (Zone 2)",
          detail: rw.sunDetail
        });
        sunItems.push({
          id: `${sunId}-recovery-fuel`,
          name: "Post-Long-Run Electrolytes + Protein Meal",
          type: "mobility",
          optional: true,
          recommended: "Within 45 min of finishing",
          detail: "Refill glycogen + 25–30g protein so legs bounce back fast for Monday."
        });
      }
      days.push({
        id: sunId,
        week: rw.week,
        dayIndex: 7,
        dayName: dayNames[6],
        shortDay: shortDays[6],
        isoDate: sunDate,
        displayDate: formatShortDate(sunDate),
        calendarLabel: rw.sun,
        title: rw.week === 8 ? "RACE DAY: 21.1 km Half Marathon!" : `Long Distance Run (${rw.sunKm} km)`,
        duration: rw.week === 8 ? "2h 25m – 2h 45m" : `${Math.round(rw.sunKm * 7.5)}–${Math.round(rw.sunKm * 8.5)} min`,
        purpose: rw.week === 8 ? "Half Marathon 24Jan2027 Run • First 21.1K!" : "Key aerobic endurance builder",
        category: rw.week === 8 ? "race" : "long",
        items: sunItems
      });

      return {
        week: rw.week,
        id: wId,
        dates: rw.dates,
        startDate: rw.startDate,
        runKm: rw.runKm,
        runKmDisplay: rw.runKmDisplay,
        phase: phase,
        days: days
      };
    });
  }

  return {
    meta: META,
    athleteProfile: ATHLETE_PROFILE,
    weeklyStructure: WEEKLY_STRUCTURE,
    paceGuide: PACE_GUIDE,
    raceStrategy: RACE_STRATEGY,
    strengthTemplates: STRENGTH_TEMPLATES,
    strengthPhases: STRENGTH_PHASES,
    weeks: buildWeeks()
  };
})();
