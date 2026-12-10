/**
 * Target Half Marathon — 7-Week Structured Training Plan
 * Tailored for: 32yo | 90 kg | 5'11" | Experienced Lifter | Sub-3:30 Cut-Off Target
 * 21.1 km Race Day • Sunday, 24 January 2027 (Dec 7, 2026 – Jan 24, 2027)
 * Mon: Heavy Upper + Core | Tue: Easy Run | Wed: Heavy Lower | Thu: Easy Run (+ Hills) | Fri: Rest | Sat: Mobility (+ Opt Light Upper) | Sun: Long Run
 */

window.PROGRAM_DATA = (function () {
  const META = {
    title: "Target Half Marathon",
    shortTitle: "HM",
    subtitle: "7-Week Plan • Dec 7 – Jan 24 • 3 Runs • 2 Heavy Gym + 1 Mobility • 1 Rest",
    raceDate: "2027-01-24",
    startDate: "2026-12-07",
    totalWeeks: 7,
    objective:
      "Build steadily over 7 structured weeks (Dec 7 – Jan 24) to finish your 21.1 km Half Marathon comfortably under the 3:30 cut-off (target 3:10–3:20) while preserving muscle mass and losing 2.5–3.5 kg of fat. Combines three weekly runs  with an Upper/Lower + Mobility gym split.",
    whyStructure:
      "Every session protects your legs for Sunday's long run: Heavy Upper & Core (Mon) sits right after Sunday's long run; Heavy Runner-Specific Lower (Wed) lands 4 full days before Sunday; Thursday includes rolling hills/incline prep; Friday is full rest; and Saturday is Hip/Ankle Mobility (+ optional light upper pump, zero leg load).",
    strengthPrinciple:
      "Designed for an experienced lifter: 2 heavy sessions (Upper Mon, Lower Wed) maintain muscle mass during a mild calorie deficit, while Saturday focuses on mobility. Stop 2 reps short of failure (2 RIR) on all heavy sets—never go to 0 RIR on legs. Week 4 drops to 2 sets (keep weights heavy); Week 7 tapers to light Upper Monday, mobility-only Wednesday, and full rest Saturday.",
    strengthEffort:
      "Keep weights challenging at 2 Reps in Reserve (2 RIR) to preserve muscle. If sore >48 hours after Wednesday legs, drop Gym B to 2 sets. Nutrition: mild 300–400 kcal deficit Mon–Fri with 160–180 g protein/day; maintenance calories + extra carbs Sat–Sun to fuel long runs."
  };

  // Weekly Schedule Overview (Mon – Sun)
  const WEEKLY_STRUCTURE = [
    {
      day: "Monday",
      short: "Mon",
      training: "Gym A — Heavy Upper Body & Core",
      time: "~50 min",
      purpose: "3–4 sets × 6–10 reps @ 2 RIR. Heavy compound upper-body lifts to preserve muscle + core stability. Zero leg fatigue.",
      type: "gym-a"
    },
    {
      day: "Tuesday",
      short: "Tue",
      training: "Run (Easy)",
      time: "35–55 min",
      purpose: "Conversational pace (~8:45–9:30/km) where you can speak in full sentences. Focus on relaxed cadence.",
      type: "run"
    },
    {
      day: "Wednesday",
      short: "Wed",
      training: "Gym B — Heavy Lower (Runner-Specific)",
      time: "~50 min",
      purpose: "3 sets × 8–10 reps @ 2 RIR. Squat/Leg Press, RDL, Split Squat, Glutes, Straight + Bent-Knee Calves. 4 full days before Sunday.",
      type: "gym-b"
    },
    {
      day: "Thursday",
      short: "Thu",
      training: "Run (Easy + Hills)",
      time: "35–55 min",
      purpose: "Easy pace (~8:45–9:30/km) on rolling hills or 2–3% treadmill incline to prep for Hyderabad flyovers. Wk 7: 3 km + 4 strides.",
      type: "run"
    },
    {
      day: "Friday",
      short: "Fri",
      training: "Rest",
      time: "Rest Day",
      purpose: "Full recovery day. Prioritize 7.5+ hrs sleep, hydration, and 160–180 g protein.",
      type: "rest"
    },
    {
      day: "Saturday",
      short: "Sat",
      training: "Gym C — Mobility (+ Opt. Light Upper)",
      time: "30–40 min",
      purpose: "15–20 min hip/ankle mobility + core. Optional 15–20 min light arms/shoulders/back (3–4 RIR, zero legs). Eat carbs for Sunday! (Skip in Wk 7.)",
      type: "gym-c"
    },
    {
      day: "Sunday",
      short: "Sun",
      training: "Long Run (Race: 21.1 km in Wk 7)",
      time: "75–195+ min",
      purpose: "Target 9:00–9:30/km (including 1-min walk breaks every 2–3 km) to stay comfortably ahead of the 3:30 cut-off (9:55/km). Fuel every 5 km from Wk 5.",
      type: "long"
    }
  ];

  // Running Pace & Fuelling Guide
  const PACE_GUIDE = [
    {
      type: "Easy Runs (Tue)",
      pace: "8:45 – 9:30 /km",
      tag: "Full Sentences",
      rule: "Conversational aerobic pace where you can speak in full sentences without gasping."
    },
    {
      type: "Hill Prep Runs (Thu, Wks 1–6)",
      pace: "8:45 – 9:30 /km",
      tag: "2–3% Incline / Hills",
      rule: "Run on rolling hills or a 2–3% treadmill incline to build strength for Hyderabad's flyovers. Keep effort easy—slow down on steep climbs."
    },
    {
      type: "Long Runs (Sun, Wks 1–6)",
      pace: "9:00 – 9:30 /km",
      tag: "Sub-3:30 Buffer",
      rule: "Maintain 9:00–9:30/km overall average including 1-minute walk breaks every 2–3 km. Keeps you safely ahead of the 9:55/km cut-off pace."
    },
    {
      type: "Fuelling Practice (From Week 5)",
      pace: "Every 5 km",
      tag: "Gel / Banana + Salt",
      rule: "Starting in Week 5 (14 km) and Week 6 (16 km), take a gel or banana + water/electrolytes every 5 km so your stomach is race-tested."
    },
    {
      type: "Taper Strides (Week 7 Thu)",
      pace: "4 Smooth Strides",
      tag: "Crisp & Relaxed",
      rule: "After your 3 km easy run on Thursday of Race Week, run 4 relaxed 15–20s accelerations with full walk recovery between each."
    },
    {
      type: "Race Day — Hyderabad HM",
      pace: "21.1 km • Target 3:10–3:20",
      tag: "3:30 Cut-Off",
      rule: "Start calm (~9:15/km), take 1-min walk breaks at aid stations, fuel every 5 km (5, 10, 15 km), and stay steady over the flyovers."
    }
  ];

  // Coaching Adjustments & Safety Rules
  const ADJUSTMENTS = [
    {
      title: "Week 4 (Deload Week)",
      tag: "Deload • 17 km",
      severity: "info",
      rule: "Running drops to 17 km (3.5 / 3.5 / 10 km). Keep gym weights heavy to retain muscle, but drop working sets from 3–4 down to 2 sets."
    },
    {
      title: "Week 7 (Taper & Race Week)",
      tag: "Fresh Legs",
      severity: "accent",
      rule: "Monday Gym A is light (2 sets @ 3–4 RIR). Skip heavy Wednesday legs completely (light mobility only). Skip Saturday Gym C (rest or 15-min walk)."
    },
    {
      title: "Fat Loss & Carb Cycling",
      tag: "90 kg • High Protein",
      severity: "success",
      rule: "Mon–Fri: mild 300–400 kcal deficit with 160–180 g protein/day. Sat–Sun: eat at maintenance with extra carbs to fuel Sunday's long run."
    },
    {
      title: "Never Go to Failure on Legs",
      tag: "2 RIR Rule",
      severity: "warn",
      rule: "Pushing squats or RDLs to 0 RIR causes 48–72 hr soreness that ruins Thursday's run and lingers into Sunday. Stop 2 reps short; drop to 2 sets if sore >48 hrs."
    },
    {
      title: "Missed a Run or Pain?",
      tag: "Safety First",
      severity: "info",
      rule: "Never double up missed runs—just move to the next session. Sharp or one-sided joint/shin pain means stop immediately and rest."
    }
  ];

  // Detailed 3-Day Gym Templates (Upgraded for Experienced Lifter)
  const STRENGTH_TEMPLATES = {
    gymA: {
      code: "Gym A",
      title: "Monday — Gym A: Heavy Upper Body & Core",
      duration: "~50 min",
      volumeStandard: "3–4 sets × 6–10 (2 RIR)",
      volumeCutback: "2 sets × 6–10 (Keep Heavy, Wk 4)",
      volumeTaper: "2 light sets × 8 (3–4 RIR, Wk 7)",
      subtitle: "Day after your long run—heavy upper-body tension to preserve muscle in a deficit, zero leg load.",
      exercises: [
        { key: "bench_press", name: "Barbell or Dumbbell Bench Press", std: "4 × 6–10 (2 RIR)", cut: "2 × 6–10 (heavy)", taper: "2 × 8 (light, 3–4 RIR)", category: "Horizontal Push" },
        { key: "heavy_rows", name: "Barbell, Dumbbell, or Cable Rows", std: "4 × 8–10 (2 RIR)", cut: "2 × 8–10 (heavy)", taper: "2 × 8 (light, 3–4 RIR)", category: "Horizontal Pull" },
        { key: "overhead_press", name: "Overhead Shoulder Press (BB/DB)", std: "3 × 8–10 (2 RIR)", cut: "2 × 8–10 (heavy)", taper: "2 × 8 (light, 3–4 RIR)", category: "Vertical Push" },
        { key: "lat_pulldown", name: "Lat Pulldown or Pull-ups", std: "3 × 8–10 (2 RIR)", cut: "2 × 8–10 (heavy)", taper: "2 × 8 (light, 3–4 RIR)", category: "Vertical Pull" },
        { key: "face_pulls", name: "Face Pulls or Rear Delt Flyes", std: "3 × 12–15 (2 RIR)", cut: "2 × 12–15", taper: "2 × 12 (light)", category: "Posture & Shoulders" },
        { key: "plank_core", name: "Weighted Plank or Ab Wheel", std: "3 sets (40–60s / 10–12)", cut: "2 sets", taper: "2 light sets", category: "Core" },
        { key: "dead_bug", name: "Dead Bug or Hanging Leg Raises", std: "3 × 10–12", cut: "2 × 10–12", taper: "2 light sets", category: "Core" }
      ]
    },
    gymB: {
      code: "Gym B",
      title: "Wednesday — Gym B: Heavy Lower (Runner-Specific)",
      duration: "~50 min",
      volumeStandard: "3 sets × 8–10 (2 RIR)",
      volumeCutback: "2 sets × 8–10 (Keep Heavy, Wk 4)",
      volumeTaper: "SKIP Heavy Legs — Light Mobility Only (Wk 7)",
      subtitle: "Your only heavy leg day—4 full days before Sunday. Stop 2 reps short of failure. Drop to 2 sets if sore >48 hrs.",
      exercises: [
        { key: "squat_press", name: "Barbell/Hack Squat or Leg Press", std: "3 × 8–10 (2 RIR)", cut: "2 × 8–10 (heavy)", taper: "Skip (Mobility Only)", category: "Quads & Glutes" },
        { key: "rdl", name: "Romanian Deadlift (BB or DB)", std: "3 × 8–10 (2 RIR)", cut: "2 × 8–10 (heavy)", taper: "Skip (Mobility Only)", category: "Hamstrings" },
        { key: "split_squat", name: "Bulgarian Split Squat or Weighted Step-up", std: "3 × 8–10/leg (2 RIR)", cut: "2 × 8–10/leg", taper: "Skip (Mobility Only)", category: "Single-Leg Stability" },
        { key: "hip_thrust", name: "Hip Thrust or Weighted Glute Bridge", std: "3 × 10–12 (2 RIR)", cut: "2 × 10–12", taper: "Skip (Mobility Only)", category: "Glutes" },
        { key: "calf_straight", name: "Standing Straight-Leg Calf Raises", std: "3 × 10–12 (controlled)", cut: "2 × 10–12", taper: "Skip (Light Stretch)", category: "Calves (Gastroc)" },
        { key: "calf_seated", name: "Seated Bent-Knee Calf Raises", std: "3 × 12–15 (controlled)", cut: "2 × 12–15", taper: "Skip (Light Stretch)", category: "Calves (Soleus / Achilles)" }
      ]
    },
    gymC: {
      code: "Gym C",
      title: "Saturday — Gym C: Mobility (+ Optional Light Upper)",
      duration: "30–40 min",
      volumeStandard: "Mobility + Optional Light Upper (3–4 RIR)",
      volumeCutback: "Mobility Only (20–25 min, Wk 4)",
      volumeTaper: "Skipped in Week 7 (Rest or 15-min walk)",
      subtitle: "Zero leg fatigue before Sunday's long run! Prioritize hip/ankle mobility; optional light upper pump only if feeling fresh.",
      exercises: [
        { key: "hip_mobility", name: "Hip Mobility Flow (90/90s, World's Greatest Stretch)", std: "10 min gentle flow", cut: "10 min gentle flow", taper: "", category: "Hip Mobility" },
        { key: "ankle_mobility", name: "Ankle Mobility & Tibialis/Calf Prep", std: "8–10 min gentle flow", cut: "8–10 min gentle flow", taper: "", category: "Ankle Mobility" },
        { key: "core_light", name: "Side Plank & Pallof Press", std: "3 light sets/side", cut: "2 light sets/side", taper: "", category: "Core Stability" },
        { key: "opt_upper_pump", name: "Optional: Light Arms / Lateral Raises / Band Pull-Aparts", std: "2–3 × 12–15 (3–4 RIR, zero legs)", cut: "Optional / Skip", taper: "", category: "Optional Upper Pump" }
      ]
    }
  };

  // 7-Week Phase Periodization
  const PHASES = [
    {
      period: "Weeks 1–3 • Steady Base & Hill Prep",
      weeks: [1, 2, 3],
      gym: "Heavy Upper (Mon) • Heavy Lower (Wed) • Mobility (Sat)",
      goal: "Lock in your 6-day rhythm, add Thursday hill prep for Hyderabad flyovers, and build Sunday's long run 8 → 10 → 12 km at 9:00–9:30/km."
    },
    {
      period: "Week 4 • Deload & Recovery Week",
      weeks: [4],
      gym: "2 sets (Keep Weights Heavy)",
      goal: "Running drops to 17 km and gym drops to 2 sets so fatigue clears while muscle retention stays high."
    },
    {
      period: "Week 5 • Endurance + Fuelling Test",
      weeks: [5],
      gym: "Full Upper / Lower + Mobility",
      goal: "Step up to 24 km total with a 14 km long run. Start practising race fuelling (gel or banana + electrolytes every 5 km) on Sunday!"
    },
    {
      period: "Week 6 • Peak Volume Week",
      weeks: [6],
      gym: "Full Upper / Lower + Mobility",
      goal: "Biggest week of the block (27 km total, 16 km peak long run). Rehearse race-day pace (9:00–9:30/km) and fuelling every 5 km."
    },
    {
      period: "Week 7 • Taper & Race Day (Jan 24)",
      weeks: [7],
      gym: "Light Upper Mon • Skip Heavy Legs Wed • Rest Sat",
      goal: "Keep legs 100% fresh—light Upper Monday, mobility-only Wednesday, 3 km + 4 strides Thursday, and crush 21.1 km under 3:30 on Sunday!"
    }
  ];

  // Raw 7-Week Schedule Table
  const RAW_WEEKS = [
    {
      week: 1,
      badge: "Build",
      tag: "",
      dates: "Dec 7 – Dec 13",
      startDate: "2026-12-07",
      tueKm: 4,
      thuKm: 4,
      thuLabel: "4 km Easy + Hills",
      thuStrides: false,
      sunKm: 8,
      sunLabel: "8 km Long Run",
      runKm: 16,
      runKmDisplay: "16 km",
      gymMode: "standard",
      fuelPractice: false,
      sunDetail:
        "Target 9:00–9:30/km overall average (including 1-min walk breaks every 2–3 km). Build rhythm safely."
    },
    {
      week: 2,
      badge: "Build",
      tag: "",
      dates: "Dec 14 – Dec 20",
      startDate: "2026-12-14",
      tueKm: 4,
      thuKm: 4,
      thuLabel: "4 km Easy + Hills",
      thuStrides: false,
      sunKm: 10,
      sunLabel: "10 km Long Run",
      runKm: 18,
      runKmDisplay: "18 km",
      gymMode: "standard",
      fuelPractice: false,
      sunDetail:
        "Double-digit long run! Hold 9:00–9:30/km average with 1-min walk breaks every 2–3 km. Hydrate well."
    },
    {
      week: 3,
      badge: "Build",
      tag: "",
      dates: "Dec 21 – Dec 27",
      startDate: "2026-12-21",
      tueKm: 4.5,
      thuKm: 4.5,
      thuLabel: "4.5 km Easy + Hills",
      thuStrides: false,
      sunKm: 12,
      sunLabel: "12 km Long Run",
      runKm: 21,
      runKmDisplay: "21 km",
      gymMode: "standard",
      fuelPractice: false,
      sunDetail:
        "12 km endurance milestone (~9:00–9:30/km). Stay relaxed on inclines and keep 1-min walk breaks every 2–3 km."
    },
    {
      week: 4,
      badge: "Deload",
      tag: "Deload",
      dates: "Dec 28 – Jan 3",
      startDate: "2026-12-28",
      tueKm: 3.5,
      thuKm: 3.5,
      thuLabel: "3.5 km Easy",
      thuStrides: false,
      sunKm: 10,
      sunLabel: "10 km Long Run",
      runKm: 17,
      runKmDisplay: "17 km (Deload)",
      gymMode: "cutback",
      fuelPractice: false,
      sunDetail:
        "Recovery week! Volume drops on purpose so your joints and muscles absorb Weeks 1–3. Relaxed 10 km at 9:00–9:30/km."
    },
    {
      week: 5,
      badge: "Fuel",
      tag: "Fuel Test",
      dates: "Jan 4 – Jan 10",
      startDate: "2027-01-04",
      tueKm: 5,
      thuKm: 5,
      thuLabel: "5 km Easy + Hills",
      thuStrides: false,
      sunKm: 14,
      sunLabel: "14 km Long + Fuel",
      runKm: 24,
      runKmDisplay: "24 km",
      gymMode: "standard",
      fuelPractice: true,
      fuelCheckpoints: "5 km & 10 km",
      sunDetail:
        "14 km long run (~9:00–9:30/km). Start fuelling practice today: take a gel or banana + water/electrolytes at 5 km & 10 km."
    },
    {
      week: 6,
      badge: "Peak",
      tag: "Peak",
      dates: "Jan 11 – Jan 17",
      startDate: "2027-01-11",
      tueKm: 5.5,
      thuKm: 5.5,
      thuLabel: "5.5 km Easy + Hills",
      thuStrides: false,
      sunKm: 16,
      sunLabel: "16 km PEAK Long",
      runKm: 27,
      runKmDisplay: "27 km (Peak)",
      gymMode: "standard",
      fuelPractice: true,
      fuelCheckpoints: "5 km, 10 km & 15 km",
      sunDetail:
        "Peak long run of the entire plan! Hold 9:00–9:30/km, fuel every 5 km (5, 10 & 15 km), and rehearse your exact race-day kit & shoes."
    },
    {
      week: 7,
      badge: "Race",
      tag: "Taper & Race",
      dates: "Jan 18 – Jan 24",
      startDate: "2027-01-18",
      tueKm: 5,
      thuKm: 3,
      thuLabel: "3 km + 4 Strides",
      thuStrides: true,
      sunKm: 21.1,
      sunLabel: "RACE: 21.1 km!",
      runKm: 29.1,
      runKmDisplay: "8 km + 21.1 km Race",
      gymMode: "taper",
      fuelPractice: true,
      fuelCheckpoints: "5 km, 10 km & 15 km",
      sunDetail:
        "HYDERABAD HALF MARATHON — 21.1 km! Start calm (~9:15/km), take 1-min walk breaks at aid stations, fuel every 5 km, and finish strong under the 3:30 cut-off!"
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
    return PHASES.find((p) => p.weeks.includes(weekNum)) || PHASES[0];
  }

  function estimateRunDuration(km, paceMinLow, paceMinHigh) {
    const lo = Math.round((km * paceMinLow) / 5) * 5;
    const hi = Math.round((km * paceMinHigh) / 5) * 5;
    if (lo >= 60) {
      const fmt = (mins) => {
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        return m > 0 ? `${h}h ${m}m` : `${h}h`;
      };
      return `${fmt(lo)} – ${fmt(hi)}`;
    }
    return `${Math.max(20, lo)}–${Math.max(25, hi)} min`;
  }

  function buildWeeks() {
    const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const shortDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

    return RAW_WEEKS.map((rw) => {
      const phase = getPhaseForWeek(rw.week);
      const wId = `w${rw.week}`;
      const days = [];
      const isCutback = rw.gymMode === "cutback";
      const isTaper = rw.gymMode === "taper";

      // 1. MONDAY — GYM A (Heavy Upper Body & Core)
      const monDate = addDays(rw.startDate, 0);
      const monId = `${wId}-d1`;
      const monDetailNote = isTaper
        ? "Week 7 Taper: 2 light sets @ 3–4 RIR, no new exercises. Keep legs and CNS completely fresh."
        : isCutback
          ? "Week 4 Deload: Keep weights heavy, drop working sets to 2 so fatigue clears while muscle stays."
          : "3–4 sets × 6–10 reps @ 2 RIR (~50 min). Heavy upper-body tension preserves muscle in a deficit with zero leg fatigue.";

      const monItems = STRENGTH_TEMPLATES.gymA.exercises.map((ex) => ({
        id: `${monId}-${ex.key}`,
        name: ex.name,
        type: "gym-a",
        recommended: isTaper ? ex.taper : isCutback ? ex.cut : ex.std,
        detail: monDetailNote
      }));

      days.push({
        id: monId,
        week: rw.week,
        dayIndex: 1,
        dayName: dayNames[0],
        shortDay: shortDays[0],
        isoDate: monDate,
        displayDate: formatShortDate(monDate),
        calendarLabel: isTaper
          ? "Gym A (Light 2 sets)"
          : isCutback
            ? "Gym A (2 sets Heavy)"
            : "Gym A (Heavy Upper)",
        title: isTaper
          ? "Gym A: Light Upper & Core (Taper)"
          : isCutback
            ? "Gym A: Heavy Upper & Core (2 Sets — Deload)"
            : "Gym A: Heavy Upper Body & Core",
        duration: isTaper ? "~25–30 min" : isCutback ? "~35 min" : "~50 min",
        purpose: isTaper
          ? "Light 2 sets @ 3–4 RIR — stay sharp without fatigue"
          : isCutback
            ? "Deload — keep weights heavy, drop to 2 sets"
            : "Preserve upper-body muscle — zero leg load after Sunday",
        category: "gym-a",
        quickFacts: [
          { label: "Sets", value: isTaper ? "2 Light" : isCutback ? "2 Heavy" : "3–4 × 6–10" },
          { label: "Effort", value: isTaper ? "3–4 RIR" : "2 RIR" },
          { label: "Legs", value: "Zero Load" }
        ],
        items: monItems
      });

      // 2. TUESDAY — EASY RUN
      const tueDate = addDays(rw.startDate, 1);
      const tueId = `${wId}-d2`;
      days.push({
        id: tueId,
        week: rw.week,
        dayIndex: 2,
        dayName: dayNames[1],
        shortDay: shortDays[1],
        isoDate: tueDate,
        displayDate: formatShortDate(tueDate),
        calendarLabel: `${rw.tueKm} km Easy`,
        title: `Easy Run — ${rw.tueKm} km`,
        duration: estimateRunDuration(rw.tueKm, 8.75, 9.5),
        purpose: "Conversational pace (~8:45–9:30/km). Speak in full sentences.",
        category: "run",
        quickFacts: [
          { label: "Distance", value: `${rw.tueKm} km` },
          { label: "Pace", value: "8:45–9:30/km" },
          { label: "Effort", value: "Conversational" }
        ],
        items: [
          {
            id: `${tueId}-easy-run`,
            name: `Easy Run — ${rw.tueKm} km`,
            type: "run",
            km: rw.tueKm,
            recommended: "Pace: ~8:45–9:30/km • Conversational",
            detail:
              "Run at a relaxed pace where you can speak in full sentences. If you miss a run, never double up."
          },
          {
            id: `${tueId}-stretch`,
            name: "Post-Run Light Stretch & Hydrate",
            type: "mobility",
            optional: true,
            recommended: "Optional • 5–10 min",
            detail: "Easy calf, quad & hip-flexor stretch before tomorrow's leg day."
          }
        ]
      });

      // 3. WEDNESDAY — GYM B (Heavy Lower — Runner-Specific, or Mobility Only in Week 7)
      const wedDate = addDays(rw.startDate, 2);
      const wedId = `${wId}-d3`;
      if (isTaper) {
        days.push({
          id: wedId,
          week: rw.week,
          dayIndex: 3,
          dayName: dayNames[2],
          shortDay: shortDays[2],
          isoDate: wedDate,
          displayDate: formatShortDate(wedDate),
          calendarLabel: "Mobility Only (Skip Legs)",
          title: "Light Mobility Only (Skip Heavy Legs)",
          duration: "20 min",
          purpose: "Skip heavy leg lifting completely in Race Week so your legs feel springy on Sunday.",
          category: "gym-c",
          quickFacts: [
            { label: "Heavy Legs", value: "Skipped" },
            { label: "Focus", value: "Hip & Ankle Flow" },
            { label: "Goal", value: "100% Fresh Legs" }
          ],
          items: [
            {
              id: `${wedId}-taper-mob`,
              name: "Gentle Hip, Ankle & Calf Mobility Flow",
              type: "mobility",
              recommended: "15–20 min • Zero fatigue",
              detail: "Keep joints loose and blood flowing without any muscular strain before Sunday's 21.1 km."
            }
          ]
        });
      } else {
        const wedDetailNote = isCutback
          ? "Week 4 Deload: Keep weights heavy, drop to 2 sets × 8–10 @ 2 RIR."
          : "3 sets × 8–10 reps @ 2 RIR (stop 2 reps short of failure). Includes both straight-leg and bent-knee calf raises for Achilles/soleus protection at 90 kg.";

        const wedItems = STRENGTH_TEMPLATES.gymB.exercises.map((ex) => ({
          id: `${wedId}-${ex.key}`,
          name: ex.name,
          type: "gym-b",
          recommended: isCutback ? ex.cut : ex.std,
          detail: wedDetailNote
        }));

        days.push({
          id: wedId,
          week: rw.week,
          dayIndex: 3,
          dayName: dayNames[2],
          shortDay: shortDays[2],
          isoDate: wedDate,
          displayDate: formatShortDate(wedDate),
          calendarLabel: isCutback ? "Gym B Legs (2 sets Heavy)" : "Gym B (Heavy Lower)",
          title: isCutback
            ? "Gym B: Heavy Lower (2 Sets — Deload)"
            : "Gym B: Heavy Lower (Runner-Specific)",
          duration: isCutback ? "~35 min" : "~50 min",
          purpose: "Heavy, controlled, 2 reps short of failure (4 full days before Sunday's long run)",
          category: "gym-b",
          quickFacts: [
            { label: "Sets", value: isCutback ? "2 × 8–10" : "3 × 8–10" },
            { label: "Effort", value: "2 RIR (No Failure)" },
            { label: "Sore >48h?", value: "Drop to 2 Sets" }
          ],
          items: wedItems
        });
      }

      // 4. THURSDAY — EASY RUN (+ HILLS in Wks 1–3, 5–6; Easy in Wk 4; 3 km + 4 Strides in Wk 7)
      const thuDate = addDays(rw.startDate, 3);
      const thuId = `${wId}-d4`;
      const isHillDay = !isCutback && !rw.thuStrides;
      const thuItems = [
        {
          id: `${thuId}-easy-run`,
          name: isHillDay ? `Easy Run + Hills — ${rw.thuKm} km` : `Easy Run — ${rw.thuKm} km`,
          type: "run",
          km: rw.thuKm,
          recommended: isHillDay
            ? "Pace: ~8:45–9:30/km • Rolling hills or 2–3% incline"
            : "Pace: ~8:45–9:30/km • Conversational",
          detail: rw.thuStrides
            ? "Short, relaxed taper run (~8:45–9:30/km) to keep blood flowing before 4 strides."
            : isHillDay
              ? "Run on a hilly route or 2–3% treadmill incline to prep your legs for Hyderabad's flyovers. Keep breathing easy."
              : "Flat, relaxed deload run at conversational pace (~8:45–9:30/km)."
        }
      ];
      if (rw.thuStrides) {
        thuItems.push({
          id: `${thuId}-strides`,
          name: "4 Smooth Strides",
          type: "run_drill",
          recommended: "4 × ~15–20 sec relaxed fast + full walk rest",
          detail: "Smooth, quick turnover—never a sprint. Leaves your legs feeling snappy for Sunday's 21.1 km!"
        });
      } else {
        thuItems.push({
          id: `${thuId}-stretch`,
          name: "Post-Run Light Stretch & Hydrate",
          type: "mobility",
          optional: true,
          recommended: "Optional • 5–10 min",
          detail: "Gentle cooldown heading into Friday's full rest day."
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
        calendarLabel: rw.thuLabel,
        title: rw.thuStrides
          ? "Easy Run — 3 km + 4 Strides"
          : isHillDay
            ? `Easy Run (+ Hills) — ${rw.thuKm} km`
            : `Easy Run — ${rw.thuKm} km`,
        duration: estimateRunDuration(rw.thuKm, 8.75, 9.5),
        purpose: rw.thuStrides
          ? "Final race-week sharpener — crisp and relaxed"
          : isHillDay
            ? "Rolling hills or 2–3% treadmill incline for Hyderabad flyover prep"
            : "Relaxed flat recovery run (~8:45–9:30/km)",
        category: "run",
        quickFacts: [
          { label: "Distance", value: rw.thuStrides ? "3 km + 4 strides" : `${rw.thuKm} km` },
          { label: "Terrain", value: isHillDay ? "Hills / 2–3%" : "Flat" },
          { label: "Next Day", value: "Friday Rest" }
        ],
        items: thuItems
      });

      // 5. FRIDAY — REST
      const friDate = addDays(rw.startDate, 4);
      const friId = `${wId}-d5`;
      days.push({
        id: friId,
        week: rw.week,
        dayIndex: 5,
        dayName: dayNames[4],
        shortDay: shortDays[4],
        isoDate: friDate,
        displayDate: formatShortDate(friDate),
        calendarLabel: "Rest",
        title: isTaper ? "Pre-Race Rest, Sleep & Carb-Load" : "Full Rest Day",
        duration: "Rest Day",
        purpose: "Protect your recovery: 7.5+ hrs sleep, hydration, and 160–180 g protein.",
        category: "rest",
        quickFacts: [
          { label: "Activity", value: "Full Rest" },
          { label: "Protein", value: "160–180 g" },
          { label: "Sleep", value: "7.5+ hrs" }
        ],
        items: [
          {
            id: `${friId}-rest`,
            name: isTaper ? "Pre-Race Rest, Hydration & Carb-Rich Meals" : "Full Rest Day Completed",
            type: "rest",
            recommended: "Sleep 7.5+ hrs • Hydrate • Hit Protein Target",
            detail: isTaper
              ? "Two days to Race Day! Shift to carb-rich, familiar meals, hydrate with electrolytes, and get great sleep."
              : "Protect your one full rest day each week—recovery is where fitness and fat loss actually happen."
          },
          {
            id: `${friId}-walk-opt`,
            name: "Easy Casual Walk / Gentle Stretch (Optional)",
            type: "mobility",
            optional: true,
            recommended: "Optional • 10–15 min",
            detail: "Only if it feels relaxing; zero fatigue."
          }
        ]
      });

      // 6. SATURDAY — GYM C (Mobility + Optional Light Upper) OR REST / 15-MIN WALK (Week 7)
      const satDate = addDays(rw.startDate, 5);
      const satId = `${wId}-d6`;
      if (isTaper) {
        days.push({
          id: satId,
          week: rw.week,
          dayIndex: 6,
          dayName: dayNames[5],
          shortDay: shortDays[5],
          isoDate: satDate,
          displayDate: formatShortDate(satDate),
          calendarLabel: "Rest / 15m Walk",
          title: "Rest or 15-Min Walk (Skip Gym C)",
          duration: "Rest or 15 min",
          purpose: "Skip Gym C so your legs are 100% fresh for Hyderabad Race Day tomorrow!",
          category: "rest",
          quickFacts: [
            { label: "Gym C", value: "Skipped" },
            { label: "Nutrition", value: "Carb-Rich" },
            { label: "Tomorrow", value: "21.1 km Race!" }
          ],
          items: [
            {
              id: `${satId}-rest-opt`,
              name: "Option A: Full Pre-Race Rest & Kit Prep",
              type: "rest",
              altGroup: "sat-taper",
              recommended: "Skip Gym C • Lay out race kit, bib, shoes & gels/bananas",
              detail: "Eat a familiar carb-rich dinner early, hydrate with electrolytes, and sleep well."
            },
            {
              id: `${satId}-walk-opt`,
              name: "Option B: 15-Minute Easy Walk",
              type: "mobility",
              altGroup: "sat-taper",
              recommended: "Skip Gym C • Easy 15-min walk only",
              detail: "Gentle blood flow to keep legs loose without any fatigue."
            }
          ]
        });
      } else {
        const satDetail = isCutback
          ? "Week 4 Deload: Mobility & core only (~20–25 min). Eat at maintenance calories with extra carbs tonight for Sunday."
          : "15–20 min hip/ankle mobility + core. Optional 15–20 min light upper pump (3–4 RIR, zero legs). Eat maintenance calories + extra carbs tonight!";
        const satItems = STRENGTH_TEMPLATES.gymC.exercises.map((ex) => ({
          id: `${satId}-${ex.key}`,
          name: ex.name,
          type: "gym-c",
          optional: ex.key === "opt_upper_pump",
          recommended: isCutback ? ex.cut : ex.std,
          detail: satDetail
        }));

        days.push({
          id: satId,
          week: rw.week,
          dayIndex: 6,
          dayName: dayNames[5],
          shortDay: shortDays[5],
          isoDate: satDate,
          displayDate: formatShortDate(satDate),
          calendarLabel: isCutback ? "Gym C (Mobility)" : "Gym C (Mob + Opt Upper)",
          title: isCutback
            ? "Gym C: Hip/Ankle Mobility (Deload)"
            : "Gym C: Mobility (+ Optional Light Upper)",
          duration: isCutback ? "20–25 min" : "30–40 min",
          purpose: "Hip & ankle mobility + optional light upper pump — ZERO leg fatigue before Sunday!",
          category: "gym-c",
          quickFacts: [
            { label: "Mobility", value: "15–20 min" },
            { label: "Legs", value: "Zero Load" },
            { label: "Nutrition", value: "Maintenance + Carbs" }
          ],
          items: satItems
        });
      }

      // 7. SUNDAY — LONG RUN (Weeks 1–6) OR RACE DAY 21.1 KM (Week 7)
      const sunDate = addDays(rw.startDate, 6);
      const sunId = `${wId}-d7`;
      const sunItems = [];
      if (isTaper) {
        sunItems.push(
          {
            id: `${sunId}-race`,
            name: "RACE DAY — Hyderabad Half Marathon (21.1 km)",
            type: "race",
            km: 21.1,
            recommended: "Sunday, Jan 24 • Target 9:00–9:30/km (3:10–3:20) • 3:30 Cut-Off",
            detail: rw.sunDetail
          },
          {
            id: `${sunId}-race-fuel`,
            name: "Race-Day Fuelling — Gel/Banana + Electrolytes every 5 km",
            type: "fuel",
            recommended: "Checkpoints: 5 km • 10 km • 15 km + Water at every aid station",
            detail: "Stick strictly to the fuelling routine you practised in Weeks 5 & 6—nothing new on race day!"
          }
        );
      } else {
        sunItems.push({
          id: `${sunId}-long-run`,
          name: `Long Run — ${rw.sunKm} km`,
          type: "long",
          km: rw.sunKm,
          recommended: "Target: 9:00–9:30/km avg (incl. 1-min walk every 2–3 km)",
          detail: rw.sunDetail
        });
        if (rw.fuelPractice) {
          sunItems.push({
            id: `${sunId}-fuel`,
            name: "Fuelling Practice — Gel/Banana + Electrolytes every 5 km",
            type: "fuel",
            recommended: `Checkpoints: ${rw.fuelCheckpoints}`,
            detail: "Practise taking a gel or banana with water/electrolytes every 5 km so your race-day fuelling is dialled in."
          });
        }
        sunItems.push({
          id: `${sunId}-walk-recovery`,
          name: "Post-Long-Run Meal (Carbs + Protein) & Electrolytes",
          type: "mobility",
          optional: true,
          recommended: "Eat within 45 min • Maintenance calories today",
          detail: "Refuel glycogen and protein so you recover quickly for Monday's Heavy Upper session."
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
        calendarLabel: rw.sunLabel,
        title: isTaper ? "RACE DAY: 21.1 km Hyderabad Half Marathon!" : `Long Run — ${rw.sunKm} km`,
        duration: isTaper
          ? "3h 10m – 3h 20m"
          : estimateRunDuration(rw.sunKm, 9.0, 9.5),
        purpose: isTaper
          ? "Sunday, Jan 24 — Finish strong under the 3:30 cut-off!"
          : rw.fuelPractice
            ? "9:00–9:30/km avg • 1m walk/2–3 km • Practise fuelling every 5 km"
            : "9:00–9:30/km avg • 1-min walk break every 2–3 km",
        category: isTaper ? "race" : "long",
        quickFacts: isTaper
          ? [
            { label: "Distance", value: "21.1 km" },
            { label: "Target", value: "3:10–3:20" },
            { label: "Cut-Off", value: "3:30" }
          ]
          : [
            { label: "Distance", value: `${rw.sunKm} km` },
            { label: "Pace", value: "9:00–9:30/km" },
            { label: rw.fuelPractice ? "Fuel" : "Walk Breaks", value: rw.fuelPractice ? "Every 5 km" : "1m / 2–3 km" }
          ],
        items: sunItems
      });

      return {
        week: rw.week,
        id: wId,
        badge: rw.badge,
        tag: rw.tag,
        dates: rw.dates,
        startDate: rw.startDate,
        tueKm: rw.tueKm,
        thuKm: rw.thuKm,
        thuLabel: rw.thuLabel,
        sunKm: rw.sunKm,
        sunLabel: rw.sunLabel,
        runKm: rw.runKm,
        runKmDisplay: rw.runKmDisplay,
        gymMode: rw.gymMode,
        fuelPractice: rw.fuelPractice,
        phase: phase,
        days: days
      };
    });
  }

  return {
    meta: META,
    weeklyStructure: WEEKLY_STRUCTURE,
    paceGuide: PACE_GUIDE,
    adjustments: ADJUSTMENTS,
    strengthTemplates: STRENGTH_TEMPLATES,
    phases: PHASES,
    weeks: buildWeeks()
  };
})();
