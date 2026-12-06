/**
 * Target Half Marathon — 7-Week Structured Training Plan
 * 21.1 km Race Day • Sunday, 24 January 2027 (Dec 7, 2026 – Jan 24, 2027)
 * Mon: Gym A | Tue: Easy Run | Wed: Gym B | Thu: Easy Run | Fri: Rest | Sat: Gym C | Sun: Long Run
 */

window.PROGRAM_DATA = (function () {
  const META = {
    title: "Target Half Marathon",
    shortTitle: "Target HM",
    subtitle: "7-Week Plan • Dec 7 – Jan 24 • 3 Runs • 3 Gym • 1 Rest",
    raceDate: "2027-01-24",
    startDate: "2026-12-07",
    totalWeeks: 7,
    objective:
      "Build steadily and safely over 7 structured weeks (Dec 7 – Jan 24) to finish your 21.1 km Half Marathon strong and injury-free. Combines three conversational runs per week with three smartly spaced gym sessions—keeping legs fresh for Sunday's long run and peaking at 16 km before a disciplined Race Week taper.",
    whyStructure:
      "Every session is placed to protect your legs for Sunday's long run: Gym A (upper body & core) sits on Monday right after the long run; Gym B (your only real leg day) lands on Wednesday—four full days before the long run; Friday is a dedicated rest day; and Saturday's Gym C stays light (band/bodyweight & mobility, zero heavy legs) before Sunday's long distance build.",
    strengthPrinciple:
      "Three balanced gym sessions support your running without piling on leg fatigue: Upper Body & Core (Mon), Controlled Leg Strength stopping 2 reps short of failure (Wed), and Light Full-Body & Hip/Ankle Mobility (Sat). Volume dials down to 2 sets in Week 4 and half volume in Week 7 (skipping Gym C before Race Day).",
    strengthEffort:
      "Stop 2 reps short of failure on Gym B (legs). If you are sore for more than 48 hours after leg day, drop to 2 sets. During Week 4 recovery, keep all gym sessions to 2 sets; during Week 7 taper, cut Gym A & B to half volume with no new exercises and skip Gym C."
  };

  // Weekly Schedule Overview (Mon – Sun)
  const WEEKLY_STRUCTURE = [
    {
      day: "Monday",
      short: "Mon",
      training: "Gym A — Upper Body & Core",
      time: "~45 min",
      purpose: "3 sets × 8–12. Day after your long run, so keep it light on the legs.",
      type: "gym-a"
    },
    {
      day: "Tuesday",
      short: "Tue",
      training: "Run (Easy)",
      time: "30–55 min",
      purpose: "Conversational pace (~8:45–9:30/km) where you can speak in full sentences. Slow down on hills.",
      type: "run"
    },
    {
      day: "Wednesday",
      short: "Wed",
      training: "Gym B — Legs",
      time: "~45 min",
      purpose: "3 sets × 8–10, controlled, stopping 2 reps short of failure. Your only real leg day—4 days before the long run.",
      type: "gym-b"
    },
    {
      day: "Thursday",
      short: "Thu",
      training: "Run (Easy)",
      time: "30–55 min",
      purpose: "Conversational easy pace (~8:45–9:30/km). Week 7 switches to 3 km + 4 strides to stay sharp.",
      type: "run"
    },
    {
      day: "Friday",
      short: "Fri",
      training: "Rest",
      time: "Rest Day",
      purpose: "Full recovery day. Prioritize sleep, hydration, and nutrition with 6 training days a week.",
      type: "rest"
    },
    {
      day: "Saturday",
      short: "Sat",
      training: "Gym C — Light Full Body & Mobility",
      time: "30–40 min",
      purpose: "Band/bodyweight full-body work, core, hip & ankle mobility. No heavy legs before Sunday! (Skip in Week 7: rest or 15-min walk.)",
      type: "gym-c"
    },
    {
      day: "Sunday",
      short: "Sun",
      training: "Long Run (Race: 21.1 km in Wk 7)",
      time: "75–165+ min",
      purpose: "30–60 sec/km slower than easy pace (~9:15–10:30/km). Take a 1-min walk break every 2–3 km if needed. Practise fuelling from Week 5.",
      type: "long"
    }
  ];

  // Running Pace & Fuelling Guide
  const PACE_GUIDE = [
    {
      type: "Easy Runs (Tue & Thu)",
      pace: "8:45 – 9:30 /km",
      tag: "Full Sentences",
      rule: "A conversational pace where you can speak in full sentences without gasping. Slow down whenever the route is hilly."
    },
    {
      type: "Long Runs (Sun, Wks 1–6)",
      pace: "9:15 – 10:30 /km",
      tag: "30–60s Slower",
      rule: "Run 30 to 60 seconds per km slower than your easy pace. Take a 1-minute walk break every 2 to 3 km whenever needed."
    },
    {
      type: "Fuelling Practice (From Week 5)",
      pace: "Every 5 km",
      tag: "Gel or Banana",
      rule: "Starting in Week 5 (14 km) and Week 6 (16 km), practise taking a gel or banana every 5 km so your stomach is race-tested."
    },
    {
      type: "Taper Strides (Week 7 Thu)",
      pace: "4 Smooth Strides",
      tag: "Crisp & Relaxed",
      rule: "After your 3 km easy run on Thursday of Race Week, run 4 relaxed accelerations with full walk recovery between each."
    },
    {
      type: "Race Day — Half Marathon",
      pace: "21.1 km • Jan 24",
      tag: "Stay Patient",
      rule: "Start at a calm, controlled pace, take 1-min walk breaks at aid stations if helpful, and fuel every 5 km just like you practised."
    }
  ];

  // Coaching Adjustments & Safety Rules
  const ADJUSTMENTS = [
    {
      title: "Week 4 (Easier Week)",
      tag: "Deload • 17 km",
      severity: "info",
      rule: "The volume drops on purpose (3.5 / 3.5 / 10 km). Use it to absorb Weeks 1–3 and recover, and keep all gym sessions to 2 sets."
    },
    {
      title: "Week 7 (Taper & Race Week)",
      tag: "Fresh Legs",
      severity: "accent",
      rule: "Gym A and Gym B stay light with half the volume and no new exercises. Skip Gym C on Saturday—take full rest or an easy 15-minute walk so your legs are 100% fresh for Sunday's 21.1 km."
    },
    {
      title: "Pain or Exhaustion",
      tag: "Safety First",
      severity: "warn",
      rule: "If you feel pain or are exhausted, repeat the week instead of pushing on. Sharp or one-sided pain means stop immediately and rest."
    },
    {
      title: "Missed a Run?",
      tag: "Never Double Up",
      severity: "info",
      rule: "If you miss a run, don't double up or try to make up the kilometres. Simply move on to the next scheduled session."
    },
    {
      title: "Sleep, Food & 48-Hr Soreness",
      tag: "6 Training Days",
      severity: "success",
      rule: "Sleep and food matter much more with six training days a week. If you're sore for more than 48 hours after Wednesday's leg day, drop Gym B to 2 sets."
    }
  ];

  // Detailed 3-Day Gym Templates (Gym A, Gym B, Gym C)
  const STRENGTH_TEMPLATES = {
    gymA: {
      code: "Gym A",
      title: "Monday — Gym A: Upper Body & Core",
      duration: "~45 min",
      volumeStandard: "3 sets × 8–12",
      volumeCutback: "2 sets × 8–12 (Week 4)",
      volumeTaper: "1–2 light sets (½ volume, Week 7)",
      subtitle: "Day after your long run—keep it light on the legs.",
      exercises: [
        { key: "pushups_bench", name: "Push-ups or Bench Press", std: "3 × 8–12", cut: "2 × 8–12", taper: "1–2 × 8 (light)", category: "Upper Push" },
        { key: "rows_lat", name: "Rows or Lat Pulldown", std: "3 × 8–12", cut: "2 × 8–12", taper: "1–2 × 8 (light)", category: "Upper Pull" },
        { key: "shoulder_press", name: "Shoulder Press", std: "3 × 8–12", cut: "2 × 8–12", taper: "1–2 × 8 (light)", category: "Shoulders" },
        { key: "plank", name: "Plank", std: "3 sets (30–45s)", cut: "2 sets (30–45s)", taper: "1–2 light sets", category: "Core" },
        { key: "dead_bug", name: "Dead Bug", std: "3 × 8–12/side", cut: "2 × 8–12/side", taper: "1–2 × 8/side (light)", category: "Core" },
        { key: "side_plank", name: "Side Plank", std: "3 sets/side", cut: "2 sets/side", taper: "1–2 light sets/side", category: "Core" }
      ]
    },
    gymB: {
      code: "Gym B",
      title: "Wednesday — Gym B: Legs",
      duration: "~45 min",
      volumeStandard: "3 sets × 8–10 (2 RIR)",
      volumeCutback: "2 sets × 8–10 (Week 4)",
      volumeTaper: "1–2 light sets (½ volume, Week 7)",
      subtitle: "Controlled, stopping 2 reps short of failure. Your only real leg day—4 days before the long run. Drop to 2 sets if sore >48 hrs.",
      exercises: [
        { key: "goblet_squat", name: "Goblet Squat", std: "3 × 8–10 (2 RIR)", cut: "2 × 8–10 (2 RIR)", taper: "1–2 × 8 (light)", category: "Quads & Glutes" },
        { key: "rdl", name: "Romanian Deadlift", std: "3 × 8–10 (2 RIR)", cut: "2 × 8–10 (2 RIR)", taper: "1–2 × 8 (light)", category: "Hamstrings" },
        { key: "split_squat", name: "Split Squat or Step-up", std: "3 × 8–10/leg", cut: "2 × 8–10/leg", taper: "1–2 × 6–8/leg (light)", category: "Single-Leg" },
        { key: "glute_bridge", name: "Glute Bridge", std: "3 × 8–10 (controlled)", cut: "2 × 8–10 (controlled)", taper: "1–2 × 8 (light)", category: "Glutes" },
        { key: "calf_raises", name: "Calf Raises", std: "3 × 8–10 (controlled)", cut: "2 × 8–10 (controlled)", taper: "1–2 × 8 (light)", category: "Calves" }
      ]
    },
    gymC: {
      code: "Gym C",
      title: "Saturday — Gym C: Light Full Body & Mobility",
      duration: "30–40 min",
      volumeStandard: "Light band / bodyweight",
      volumeCutback: "2 light sets (Week 4)",
      volumeTaper: "Skipped in Week 7 (Rest or 15-min walk)",
      subtitle: "No heavy legs because you run long the next morning. Skip completely in Week 7.",
      exercises: [
        { key: "light_fullbody", name: "Light Full-Body Circuit (Band or Bodyweight)", std: "3 light sets", cut: "2 light sets", taper: "", category: "Full Body" },
        { key: "core_light", name: "Core Stability Work", std: "3 light sets", cut: "2 light sets", taper: "", category: "Core" },
        { key: "hip_mobility", name: "Hip Mobility Flow", std: "8–10 min gentle flow", cut: "8–10 min gentle flow", taper: "", category: "Hip Mobility" },
        { key: "ankle_mobility", name: "Ankle Mobility & Lower-Leg Prep", std: "6–8 min gentle flow", cut: "6–8 min gentle flow", taper: "", category: "Ankle Mobility" }
      ]
    }
  };

  // 7-Week Phase Periodization
  const PHASES = [
    {
      period: "Weeks 1–3 • Steady Base Build",
      weeks: [1, 2, 3],
      gym: "3 sets (A, B, C)",
      goal: "Establish your 6-day rhythm, keep all runs conversational (8:45–9:30/km), and build Sunday's long run 8 → 10 → 12 km."
    },
    {
      period: "Week 4 • Easier Recovery Week",
      weeks: [4],
      gym: "2 sets (A, B, C)",
      goal: "Volume drops on purpose to 17 km. Use this week to absorb training and recover—keep all gym sessions to 2 sets."
    },
    {
      period: "Week 5 • Endurance + Fuelling",
      weeks: [5],
      gym: "3 sets (A, B, C)",
      goal: "Step up to 24 km total with a 14 km long run. Start practising fuelling (a gel or banana every 5 km) on Sunday!"
    },
    {
      period: "Week 6 • Peak Volume Week",
      weeks: [6],
      gym: "3 sets (A, B, C)",
      goal: "Biggest week of the block (27 km total, 16 km peak long run). Rehearse race-day fuelling every 5 km and prioritise sleep."
    },
    {
      period: "Week 7 • Taper & Race Day (Jan 24)",
      weeks: [7],
      gym: "½ vol A/B • Skip C",
      goal: "Keep Gym A & B light at half volume (no new exercises), skip Gym C for rest or a 15-min walk Saturday, and crush 21.1 km Sunday!"
    }
  ];

  // Raw 7-Week Schedule Table (Exact Data from User)
  const RAW_WEEKS = [
    {
      week: 1,
      badge: "Build",
      tag: "",
      dates: "Dec 7 – Dec 13",
      startDate: "2026-12-07",
      tueKm: 4,
      thuKm: 4,
      thuLabel: "4 km Easy",
      thuStrides: false,
      sunKm: 8,
      sunLabel: "8 km Long Run",
      runKm: 16,
      runKmDisplay: "16 km",
      gymMode: "standard",
      fuelPractice: false,
      sunDetail:
        "Run 30–60 sec/km slower than easy pace (~9:15–10:30/km). Take a 1-minute walk break every 2–3 km if needed."
    },
    {
      week: 2,
      badge: "Build",
      tag: "",
      dates: "Dec 14 – Dec 20",
      startDate: "2026-12-14",
      tueKm: 4,
      thuKm: 4,
      thuLabel: "4 km Easy",
      thuStrides: false,
      sunKm: 10,
      sunLabel: "10 km Long Run",
      runKm: 18,
      runKmDisplay: "18 km",
      gymMode: "standard",
      fuelPractice: false,
      sunDetail:
        "Double-digit long run! Stay 30–60 sec/km slower than easy pace (~9:15–10:30/km) with a 1-min walk break every 2–3 km if needed."
    },
    {
      week: 3,
      badge: "Build",
      tag: "",
      dates: "Dec 21 – Dec 27",
      startDate: "2026-12-21",
      tueKm: 4.5,
      thuKm: 4.5,
      thuLabel: "4.5 km Easy",
      thuStrides: false,
      sunKm: 12,
      sunLabel: "12 km Long Run",
      runKm: 21,
      runKmDisplay: "21 km",
      gymMode: "standard",
      fuelPractice: false,
      sunDetail:
        "12 km endurance milestone (~9:15–10:30/km). Stay relaxed, hydrate well, and take 1-min walk breaks every 2–3 km as needed."
    },
    {
      week: 4,
      badge: "Easier",
      tag: "Easier",
      dates: "Dec 28 – Jan 3",
      startDate: "2026-12-28",
      tueKm: 3.5,
      thuKm: 3.5,
      thuLabel: "3.5 km Easy",
      thuStrides: false,
      sunKm: 10,
      sunLabel: "10 km Long Run",
      runKm: 17,
      runKmDisplay: "17 km (Easier)",
      gymMode: "cutback",
      fuelPractice: false,
      sunDetail:
        "Easier cutback week! Volume drops on purpose to help you recover—enjoy a relaxed 10 km at ~9:15–10:30/km."
    },
    {
      week: 5,
      badge: "Fuel",
      tag: "Fuel Test",
      dates: "Jan 4 – Jan 10",
      startDate: "2027-01-04",
      tueKm: 5,
      thuKm: 5,
      thuLabel: "5 km Easy",
      thuStrides: false,
      sunKm: 14,
      sunLabel: "14 km Long + Fuel",
      runKm: 24,
      runKmDisplay: "24 km",
      gymMode: "standard",
      fuelPractice: true,
      fuelCheckpoints: "5 km & 10 km",
      sunDetail:
        "14 km long run (~9:15–10:30/km). Start fuelling practice today: take a gel or banana every 5 km (at 5 km & 10 km), plus 1-min walk breaks every 2–3 km if needed."
    },
    {
      week: 6,
      badge: "Peak",
      tag: "Peak",
      dates: "Jan 11 – Jan 17",
      startDate: "2027-01-11",
      tueKm: 5.5,
      thuKm: 5.5,
      thuLabel: "5.5 km Easy",
      thuStrides: false,
      sunKm: 16,
      sunLabel: "16 km PEAK Long",
      runKm: 27,
      runKmDisplay: "27 km (Peak)",
      gymMode: "standard",
      fuelPractice: true,
      fuelCheckpoints: "5 km, 10 km & 15 km",
      sunDetail:
        "Peak long run of the entire plan! Stay patient (~9:15–10:30/km), practise fuelling (gel or banana every 5 km: 5, 10 & 15 km), and use 1-min walk breaks as needed."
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
        "TARGET HALF MARATHON — 21.1 km! Trust your 7 weeks of training, start calm, fuel with a gel or banana every 5 km, take 1-min walk breaks if helpful, and soak in your finish!"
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

      // 1. MONDAY — GYM A (Upper Body & Core)
      const monDate = addDays(rw.startDate, 0);
      const monId = `${wId}-d1`;
      const monDetailNote = isTaper
        ? "Week 7 Taper: Half volume, light weights, no new exercises. Keep legs completely fresh."
        : isCutback
        ? "Week 4 Recovery: Keep gym sessions to 2 sets. Day after your long run—keep it light on the legs."
        : "3 sets of 8–12 (~45 min). Day after your long run, so keep it light on the legs.";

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
          ? "Gym A (Light ½ vol)"
          : isCutback
          ? "Gym A (2 sets)"
          : "Gym A (Upper & Core)",
        title: isTaper
          ? "Gym A: Light Upper & Core (½ Vol)"
          : isCutback
          ? "Gym A: Upper & Core (2 Sets)"
          : "Gym A: Upper Body & Core",
        duration: isTaper ? "~25 min" : isCutback ? "~30–35 min" : "~45 min",
        purpose: isTaper
          ? "Half volume & light — no new exercises"
          : isCutback
          ? "Recovery week — 2 sets, light on legs"
          : "Day after long run — keep it light on legs",
        category: "gym-a",
        quickFacts: [
          { label: "Sets", value: isTaper ? "½ Volume" : isCutback ? "2 sets" : "3 × 8–12" },
          { label: "Focus", value: "Upper + Core" },
          { label: "Legs", value: "Keep Light" }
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
        purpose: "Conversational pace (~8:45–9:30/km). Slow down if it's hilly.",
        category: "run",
        quickFacts: [
          { label: "Distance", value: `${rw.tueKm} km` },
          { label: "Pace", value: "8:45–9:30/km" },
          { label: "Effort", value: "Full Sentences" }
        ],
        items: [
          {
            id: `${tueId}-easy-run`,
            name: `Easy Run — ${rw.tueKm} km`,
            type: "run",
            km: rw.tueKm,
            recommended: "Pace: ~8:45–9:30/km • Conversational",
            detail:
              "Run at a pace where you can speak in full sentences. Slow down if it's hilly—if you miss a run, don't double up."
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

      // 3. WEDNESDAY — GYM B (Legs)
      const wedDate = addDays(rw.startDate, 2);
      const wedId = `${wId}-d3`;
      const wedDetailNote = isTaper
        ? "Week 7 Taper: Stay light with half the volume and no new exercises so legs feel springy on Sunday."
        : isCutback
        ? "Week 4 Recovery: 2 sets of 8–10, controlled, stopping 2 reps short of failure."
        : "3 sets of 8–10, controlled, stopping 2 reps short of failure. Your only real leg day—4 days before the long run. Sore >48 hrs? Drop to 2 sets.";

      const wedItems = STRENGTH_TEMPLATES.gymB.exercises.map((ex) => ({
        id: `${wedId}-${ex.key}`,
        name: ex.name,
        type: "gym-b",
        recommended: isTaper ? ex.taper : isCutback ? ex.cut : ex.std,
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
        calendarLabel: isTaper
          ? "Gym B (Light ½ vol)"
          : isCutback
          ? "Gym B Legs (2 sets)"
          : "Gym B (Legs)",
        title: isTaper
          ? "Gym B: Light Legs (½ Volume)"
          : isCutback
          ? "Gym B: Legs (2 Sets — Recovery)"
          : "Gym B: Legs",
        duration: isTaper ? "~25 min" : isCutback ? "~30–35 min" : "~45 min",
        purpose: isTaper
          ? "Half volume, light & controlled — no new exercises"
          : "Controlled, 2 reps short of failure (4 days before long run)",
        category: "gym-b",
        quickFacts: [
          { label: "Sets", value: isTaper ? "½ Volume" : isCutback ? "2 × 8–10" : "3 × 8–10" },
          { label: "Effort", value: "2 Reps in Reserve" },
          { label: "Sore >48h?", value: "Drop to 2 Sets" }
        ],
        items: wedItems
      });

      // 4. THURSDAY — EASY RUN (or Week 7: 3 km + 4 strides)
      const thuDate = addDays(rw.startDate, 3);
      const thuId = `${wId}-d4`;
      const thuItems = [
        {
          id: `${thuId}-easy-run`,
          name: `Easy Run — ${rw.thuKm} km`,
          type: "run",
          km: rw.thuKm,
          recommended: "Pace: ~8:45–9:30/km • Conversational",
          detail: rw.thuStrides
            ? "Short, relaxed taper run (~8:45–9:30/km) to keep blood flowing before 4 strides."
            : "Speak-in-full-sentences pace (~8:45–9:30/km). Slow down if it's hilly."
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
        title: rw.thuStrides ? "Easy Run — 3 km + 4 Strides" : `Easy Run — ${rw.thuKm} km`,
        duration: estimateRunDuration(rw.thuKm, 8.75, 9.5),
        purpose: rw.thuStrides
          ? "Final race-week sharpener — crisp and relaxed"
          : "Conversational pace (~8:45–9:30/km). Slow down if it's hilly.",
        category: "run",
        quickFacts: [
          { label: "Distance", value: rw.thuStrides ? "3 km + 4 strides" : `${rw.thuKm} km` },
          { label: "Pace", value: "8:45–9:30/km" },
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
        title: isTaper ? "Pre-Race Rest, Sleep & Fuel" : "Full Rest Day",
        duration: "Rest Day",
        purpose: "Sleep and food matter more with six training days a week.",
        category: "rest",
        quickFacts: [
          { label: "Activity", value: "Full Rest" },
          { label: "Priority", value: "Sleep & Nutrition" },
          { label: "Legs", value: "Recover" }
        ],
        items: [
          {
            id: `${friId}-rest`,
            name: isTaper ? "Pre-Race Rest, Hydration & Carb-Rich Meals" : "Full Rest Day Completed",
            type: "rest",
            recommended: "Sleep 7.5+ hrs • Eat Well • Hydrate",
            detail: isTaper
              ? "Two days to Race Day! Keep meals familiar and carb-rich, hydrate steadily, and get great sleep."
              : "Protect your one full rest day each week—recovery is where fitness actually gets built."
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

      // 6. SATURDAY — GYM C (Weeks 1–6) OR REST / 15-MIN WALK (Week 7)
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
          purpose: "Skip Gym C so your legs are 100% fresh for race day tomorrow!",
          category: "rest",
          quickFacts: [
            { label: "Gym C", value: "Skipped" },
            { label: "Option", value: "Rest or 15m Walk" },
            { label: "Tomorrow", value: "21.1 km Race!" }
          ],
          items: [
            {
              id: `${satId}-rest-opt`,
              name: "Option A: Full Pre-Race Rest & Kit Prep",
              type: "rest",
              altGroup: "sat-taper",
              recommended: "Skip Gym C • Lay out race kit, shoes & gels/bananas",
              detail: "Completing either Option A or Option B marks Saturday 100% done! Early dinner and sleep."
            },
            {
              id: `${satId}-walk-opt`,
              name: "Option B: 15-Minute Easy Walk",
              type: "mobility",
              altGroup: "sat-taper",
              recommended: "Skip Gym C • Easy 15-min walk only",
              detail: "Gentle blood flow to keep legs loose without any fatigue. Completing either option finishes Saturday!"
            }
          ]
        });
      } else {
        const satDetail = isCutback
          ? "Week 4 Recovery: Keep to 2 light sets (~30 min). Band or bodyweight only—no heavy legs before Sunday's long run."
          : "30–40 min total of light band/bodyweight work, core, hip & ankle mobility. No heavy legs because you run long tomorrow morning.";
        const satItems = STRENGTH_TEMPLATES.gymC.exercises.map((ex) => ({
          id: `${satId}-${ex.key}`,
          name: ex.name,
          type: "gym-c",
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
          calendarLabel: isCutback ? "Gym C (2 sets)" : "Gym C (Light & Mob)",
          title: isCutback
            ? "Gym C: Light Full Body & Mobility (2 Sets)"
            : "Gym C: Light Full Body & Mobility",
          duration: isCutback ? "25–30 min" : "30–40 min",
          purpose: "Band/bodyweight, core, hip & ankle mobility — no heavy legs before Sunday!",
          category: "gym-c",
          quickFacts: [
            { label: "Duration", value: isCutback ? "25–30 min" : "30–40 min" },
            { label: "Load", value: "Band / Bodyweight" },
            { label: "Legs", value: "No Heavy Work" }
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
            name: "RACE DAY — Target Half Marathon (21.1 km)",
            type: "race",
            km: 21.1,
            recommended: "Sunday, Jan 24 • Start calm • 1-min walk breaks OK",
            detail: rw.sunDetail
          },
          {
            id: `${sunId}-race-fuel`,
            name: "Race-Day Fuelling — Gel or Banana every 5 km",
            type: "fuel",
            recommended: "Checkpoints: 5 km • 10 km • 15 km + Water",
            detail: "Follow the exact fuelling routine you practised in Weeks 5 & 6—nothing new on race day!"
          }
        );
      } else {
        sunItems.push({
          id: `${sunId}-long-run`,
          name: `Long Run — ${rw.sunKm} km`,
          type: "long",
          km: rw.sunKm,
          recommended: "Pace: ~9:15–10:30/km (30–60s slower than easy)",
          detail: rw.sunDetail
        });
        if (rw.fuelPractice) {
          sunItems.push({
            id: `${sunId}-fuel`,
            name: `Fuelling Practice — Gel or Banana every 5 km`,
            type: "fuel",
            recommended: `Checkpoints: ${rw.fuelCheckpoints}`,
            detail: "Practise taking a gel or banana every 5 km with water so your race-day fuelling is dialled in."
          });
        }
        sunItems.push({
          id: `${sunId}-walk-recovery`,
          name: "Post-Long-Run Meal, Electrolytes & Recovery",
          type: "mobility",
          optional: true,
          recommended: "Optional • Eat & hydrate within 45 min",
          detail: "Good food and sleep help you recover for Monday's upper-body Gym A."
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
        title: isTaper ? "RACE DAY: 21.1 km Half Marathon!" : `Long Run — ${rw.sunKm} km`,
        duration: isTaper
          ? "3h 00m – 3h 30m"
          : estimateRunDuration(rw.sunKm, 9.25, 10.5),
        purpose: isTaper
          ? "Sunday, Jan 24 — Target Half Marathon!"
          : rw.fuelPractice
          ? "30–60s/km slower than easy • Walk breaks OK • Practise fuelling every 5 km"
          : "30–60s/km slower than easy • Take 1-min walk break every 2–3 km if needed",
        category: isTaper ? "race" : "long",
        quickFacts: isTaper
          ? [
              { label: "Distance", value: "21.1 km" },
              { label: "Fuelling", value: "Every 5 km" },
              { label: "Strategy", value: "Start Calm" }
            ]
          : [
              { label: "Distance", value: `${rw.sunKm} km` },
              { label: "Pace", value: "9:15–10:30/km" },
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
