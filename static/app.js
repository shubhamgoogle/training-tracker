/**
 * Target Half Marathon — Studio Sidebar Frontend
 * Strictly uses safe DOM creation APIs (createElement, textContent, replaceChildren)
 * and synchronizes state between the server SQLite database and browser localStorage.
 */

(function () {
  "use strict";

  const STORAGE_KEY = "target_half_marathon_progress_v1";
  const THEME_STORAGE_KEY = "target_half_marathon_theme";
  const DATA = window.PROGRAM_DATA;

  let csrfToken = "";
  let state = {
    logs: {},
    notes: {},
    swaps: {}
  };

  let stravaState = {
    configured: false,
    connected: false,
    athleteName: "",
    lastSyncedAt: 0,
    callbackDomain: "127.0.0.1",
    activities: []
  };

  let healthState = {
    configured: false,
    connected: false,
    lastSyncedAt: 0,
    hasNutritionScope: false,
    redirectUri: "",
    metrics: [],
    exercises: [],
    nutritionLogs: []
  };

  let healthFilter = {
    preset: "day", // "day" | "7d" | "14d" | "30d" | "block" | "custom"
    selectedDate: "",
    startDate: "",
    endDate: "",
    initialized: false
  };

  let healthChartState = {
    activeMetric: null, // null or key in HEALTH_METRIC_CHARTS
    chartType: "bar" // "bar" | "line"
  };

  const DEFAULT_DAY_ORDER = [1, 2, 3, 4, 5, 6, 7];

  const CATEGORY_META = {
    "gym-a": { pill: "GYM A • UPPER & CORE", short: "GYM A" },
    "gym-b": { pill: "GYM B • LEGS", short: "GYM B" },
    "gym-c": { pill: "GYM C • MOBILITY", short: "GYM C" },
    run: { pill: "EASY RUN", short: "RUN" },
    long: { pill: "LONG RUN", short: "LONG" },
    rest: { pill: "REST DAY", short: "REST" },
    race: { pill: "RACE DAY • 21.1 KM", short: "21.1K" }
  };

  const VIEW_TITLES = {
    "view-today": "Today's Workout",
    "view-progress": "Progress & Stats",
    "view-schedule": "7-Week Schedule",
    "view-strava": "Strava Sync",
    "view-health": "Fitbit / Health",
    "view-gym": "Gym A / B / C",
    "view-pace": "Pace Lab & Fuel",
    "view-rules": "Rules & Taper",
    "view-settings": "Backup & Settings"
  };

  let activeWeekNum = 1;
  let activeDayIndex = 1;
  let swapPanelOpen = false;
  let timerPanelOpen = false;
  let toastTimeoutId = null;
  let activeGymPreviewMode = "std";

  // Built-in Rest / Walk-Break Timer State
  let timerPresetSec = 60;
  let timerRemainingSec = 60;
  let timerIntervalId = null;

  function isValidDayOrder(order) {
    if (!Array.isArray(order) || order.length !== 7) return false;
    const seen = new Set();
    for (let i = 0; i < 7; i += 1) {
      const val = order[i];
      if (typeof val !== "number" || !Number.isInteger(val) || val < 1 || val > 7) {
        return false;
      }
      seen.add(val);
    }
    return seen.size === 7;
  }

  function getWeekDayOrder(weekNum) {
    const wId = `w${weekNum}`;
    const entry = state.swaps && state.swaps[wId];
    if (entry && isValidDayOrder(entry.order)) return entry.order.slice();
    return DEFAULT_DAY_ORDER.slice();
  }

  function isWeekSwapped(weekNum) {
    return getWeekDayOrder(weekNum).some((val, idx) => val !== idx + 1);
  }

  function getEffectiveDaysForWeek(weekObj) {
    const order = getWeekDayOrder(weekObj.week);
    return weekObj.days.map((slotDay) => {
      const routineDayIndex = order[slotDay.dayIndex - 1] || slotDay.dayIndex;
      const routineDay =
        weekObj.days.find((d) => d.dayIndex === routineDayIndex) || slotDay;
      return {
        slotId: slotDay.id,
        week: slotDay.week,
        dayIndex: slotDay.dayIndex,
        dayName: slotDay.dayName,
        shortDay: slotDay.shortDay,
        isoDate: slotDay.isoDate,
        displayDate: slotDay.displayDate,
        id: routineDay.id,
        routineDayIndex: routineDay.dayIndex,
        originalDayName: routineDay.dayName,
        originalShortDay: routineDay.shortDay,
        isSwapped: routineDay.dayIndex !== slotDay.dayIndex,
        calendarLabel: routineDay.calendarLabel,
        title: routineDay.title,
        duration: routineDay.duration,
        purpose: routineDay.purpose,
        category: routineDay.category,
        quickFacts: routineDay.quickFacts || [],
        items: routineDay.items
      };
    });
  }

  function getDayRunKm(day) {
    let km = 0;
    day.items.forEach((item) => {
      if (typeof item.km === "number") km += item.km;
    });
    return Math.round(km * 10) / 10;
  }

  function loadLocalCache() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        if (parsed.logs && typeof parsed.logs === "object") state.logs = parsed.logs;
        if (parsed.notes && typeof parsed.notes === "object") state.notes = parsed.notes;
        if (parsed.swaps && typeof parsed.swaps === "object") state.swaps = parsed.swaps;
      }
    } catch (_err) {
      // Ignore storage access errors
    }
  }

  function saveLocalCache() {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ logs: state.logs, notes: state.notes, swaps: state.swaps })
      );
    } catch (_err) {
      // Ignore quota errors
    }
  }

  function setSyncIndicator(text, isWarning) {
    const el = document.getElementById("sync-status");
    const dot = document.getElementById("sync-dot");
    if (el) el.textContent = text;
    if (dot) dot.classList.toggle("warning", Boolean(isWarning));
  }

  function showToast(message) {
    const banner = document.getElementById("toast-banner");
    if (!banner) return;
    banner.textContent = message;
    banner.classList.add("visible");
    if (toastTimeoutId) window.clearTimeout(toastTimeoutId);
    toastTimeoutId = window.setTimeout(() => {
      banner.classList.remove("visible");
    }, 2200);
  }

  function isItemCompleted(itemId) {
    return Boolean(state.logs[itemId] && state.logs[itemId].completed);
  }

  function getDayProgress(day) {
    let requiredUnits = 0;
    let completedUnits = 0;
    let anyTouched = false;
    const seenAltGroups = new Set();

    day.items.forEach((item) => {
      const done = isItemCompleted(item.id);
      if (done) anyTouched = true;
      if (item.optional) return;
      if (item.altGroup) {
        if (!seenAltGroups.has(item.altGroup)) {
          seenAltGroups.add(item.altGroup);
          requiredUnits += 1;
          const satisfied = day.items
            .filter((x) => x.altGroup === item.altGroup)
            .some((x) => isItemCompleted(x.id));
          if (satisfied) completedUnits += 1;
        }
      } else {
        requiredUnits += 1;
        if (done) completedUnits += 1;
      }
    });

    const isComplete = requiredUnits > 0 && completedUnits >= requiredUnits;
    const isPartial = !isComplete && (completedUnits > 0 || anyTouched);
    return {
      requiredUnits,
      completedUnits,
      isComplete,
      isPartial,
      status: isComplete ? "done" : isPartial ? "partial" : "pending"
    };
  }

  function getStravaRunsForDate(isoDate) {
    return (stravaState.activities || []).filter((a) => a.startDate === isoDate);
  }

  function getStravaBlockRuns() {
    const start = DATA.meta.startDate;
    const end = DATA.meta.raceDate;
    return (stravaState.activities || []).filter(
      (a) => a.startDate >= start && a.startDate <= end
    );
  }

  function getStravaKmForWeek(weekObj) {
    const weekDates = new Set(weekObj.days.map((d) => d.isoDate));
    let km = 0;
    (stravaState.activities || []).forEach((a) => {
      if (weekDates.has(a.startDate)) {
        km += Number(a.distanceKm) || 0;
      }
    });
    return Math.round(km * 10) / 10;
  }

  function formatStravaPace(distKm, movingSec) {
    if (!distKm || distKm <= 0 || !movingSec || movingSec <= 0) return "--:-- /km";
    const secPerKm = movingSec / distKm;
    const mins = Math.floor(secPerKm / 60);
    const secs = Math.round(secPerKm % 60);
    if (secs === 60) return `${mins + 1}:00 /km`;
    return `${mins}:${String(secs).padStart(2, "0")} /km`;
  }

  function computeOverallStats() {
    let totalDays = 0;
    let doneDays = 0;
    let fullWeeks = 0;
    let totalRequiredUnits = 0;
    let doneRequiredUnits = 0;
    let totalPlannedKm = 0;
    let completedKm = 0;
    let stravaBlockKm = 0;

    DATA.weeks.forEach((w) => {
      totalPlannedKm += w.runKm;
      let weekDoneDays = 0;
      w.days.forEach((d) => {
        totalDays += 1;
        const prog = getDayProgress(d);
        totalRequiredUnits += prog.requiredUnits;
        doneRequiredUnits += prog.completedUnits;
        if (prog.isComplete) {
          doneDays += 1;
          weekDoneDays += 1;
        }
        // Prefer actual Strava distance for any day with synced Strava runs;
        // otherwise fall back to manually checked planned run distance (prevents double-counting).
        const stravaRuns = getStravaRunsForDate(d.isoDate);
        if (stravaRuns.length > 0) {
          const dayStravaKm = stravaRuns.reduce(
            (sum, r) => sum + (Number(r.distanceKm) || 0),
            0
          );
          completedKm += dayStravaKm;
          stravaBlockKm += dayStravaKm;
        } else {
          d.items.forEach((item) => {
            if (item.km && isItemCompleted(item.id)) completedKm += item.km;
          });
        }
      });
      if (weekDoneDays === 7) fullWeeks += 1;
    });

    return {
      totalDays,
      doneDays,
      fullWeeks,
      totalWeeks: DATA.weeks.length,
      totalRequiredUnits,
      doneRequiredUnits,
      totalPlannedKm: Math.round(totalPlannedKm * 10) / 10,
      completedKm: Math.round(completedKm * 10) / 10,
      stravaBlockKm: Math.round(stravaBlockKm * 10) / 10
    };
  }

  function getRaceDaysDiff() {
    const now = new Date();
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const parts = DATA.meta.raceDate.split("-").map(Number);
    const raceUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    return Math.round((raceUtc - todayUtc) / 86400000);
  }

  function detectCurrentProgramDay() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    const todayIso = `${y}-${m}-${d}`;

    for (const w of DATA.weeks) {
      for (const day of w.days) {
        if (day.isoDate === todayIso) {
          return { week: w.week, dayIndex: day.dayIndex, isExactMatch: true };
        }
      }
    }
    if (todayIso < DATA.meta.startDate) return { week: 1, dayIndex: 1, isExactMatch: false };
    if (todayIso > DATA.meta.raceDate) return { week: DATA.weeks.length, dayIndex: 7, isExactMatch: false };
    return { week: 1, dayIndex: 1, isExactMatch: false };
  }

  // Server Sync & API
  async function syncWithServer() {
    try {
      setSyncIndicator("Syncing...", false);
      const getRes = await window.fetch("/api/state", {
        method: "GET",
        credentials: "same-origin"
      });
      if (!getRes.ok) {
        setSyncIndicator("Offline", true);
        return;
      }
      const serverData = await getRes.json();
      if (serverData.csrfToken) csrfToken = serverData.csrfToken;

      const mergedLogs = Object.assign({}, serverData.logs || {});
      Object.keys(state.logs).forEach((id) => {
        const localEntry = state.logs[id];
        const srvEntry = mergedLogs[id];
        if (!srvEntry || localEntry.updatedAt >= srvEntry.updatedAt) mergedLogs[id] = localEntry;
      });

      const mergedNotes = Object.assign({}, serverData.notes || {});
      Object.keys(state.notes).forEach((dayId) => {
        const localNote = state.notes[dayId];
        const srvNote = mergedNotes[dayId];
        if (!srvNote || localNote.updatedAt >= srvNote.updatedAt) mergedNotes[dayId] = localNote;
      });

      const mergedSwaps = Object.assign({}, serverData.swaps || {});
      Object.keys(state.swaps || {}).forEach((weekId) => {
        const localSwap = state.swaps[weekId];
        const srvSwap = mergedSwaps[weekId];
        if (
          localSwap &&
          isValidDayOrder(localSwap.order) &&
          (!srvSwap || localSwap.updatedAt >= srvSwap.updatedAt)
        ) {
          mergedSwaps[weekId] = localSwap;
        }
      });

      state.logs = mergedLogs;
      state.notes = mergedNotes;
      state.swaps = mergedSwaps;
      if (Array.isArray(serverData.stravaActivities)) {
        stravaState.activities = serverData.stravaActivities;
      }
      if (Array.isArray(serverData.healthMetrics)) {
        healthState.metrics = serverData.healthMetrics;
      }
      if (Array.isArray(serverData.healthExercises)) {
        healthState.exercises = serverData.healthExercises;
      }
      if (Array.isArray(serverData.healthNutritionLogs)) {
        healthState.nutritionLogs = serverData.healthNutritionLogs;
      }
      saveLocalCache();
      renderAll();

      const hasData =
        Object.keys(state.logs).length > 0 ||
        Object.keys(state.notes).length > 0 ||
        Object.keys(state.swaps).length > 0;
      if (csrfToken && hasData) {
        const postRes = await window.fetch("/api/sync", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrfToken
          },
          body: JSON.stringify({
            logs: state.logs,
            notes: state.notes,
            swaps: state.swaps
          })
        });
        if (postRes.ok) {
          const synced = await postRes.json();
          if (synced.logs) state.logs = synced.logs;
          if (synced.notes) state.notes = synced.notes;
          if (synced.swaps) state.swaps = synced.swaps;
          saveLocalCache();
          renderAll();
        }
      }
      setSyncIndicator("Synced", false);
    } catch (_err) {
      setSyncIndicator("Local", true);
    }
  }

  async function postWithAutoSync(url, payload) {
    try {
      setSyncIndicator("Saving...", false);
      if (!csrfToken) await syncWithServer();
      if (!csrfToken) {
        setSyncIndicator("Local", true);
        return false;
      }
      let res = await window.fetch(url, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken
        },
        body: JSON.stringify(payload)
      });
      if (res.status === 403) {
        await syncWithServer();
        if (csrfToken) {
          res = await window.fetch(url, {
            method: "POST",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              "X-CSRF-Token": csrfToken
            },
            body: JSON.stringify(payload)
          });
        }
      }
      setSyncIndicator(res.ok ? "Synced" : "Local", !res.ok);
      return res.ok;
    } catch (_err) {
      setSyncIndicator("Local", true);
      return false;
    }
  }

  async function toggleExerciseItem(item, day) {
    const nowMs = Date.now();
    const nextDone = !isItemCompleted(item.id);
    const batchUpdates = [{ itemId: item.id, completed: nextDone, updatedAt: nowMs }];

    if (nextDone && item.altGroup) {
      day.items.forEach((other) => {
        if (other.id !== item.id && other.altGroup === item.altGroup && isItemCompleted(other.id)) {
          batchUpdates.push({ itemId: other.id, completed: false, updatedAt: nowMs });
        }
      });
    }

    batchUpdates.forEach((u) => {
      state.logs[u.itemId] = { completed: u.completed, updatedAt: u.updatedAt };
    });
    saveLocalCache();
    renderAll();

    showToast(nextDone ? `Checked: ${item.name}` : `Unchecked: ${item.name}`);
    await postWithAutoSync("/api/day-batch", { items: batchUpdates });
  }

  async function toggleEntireDay(day) {
    const prog = getDayProgress(day);
    const markAsDone = !prog.isComplete;
    const nowMs = Date.now();
    const batchUpdates = [];
    const handledAltGroups = new Set();

    day.items.forEach((item) => {
      if (!markAsDone) {
        batchUpdates.push({ itemId: item.id, completed: false, updatedAt: nowMs });
        return;
      }
      if (item.optional) return;
      if (item.altGroup) {
        if (!handledAltGroups.has(item.altGroup)) {
          handledAltGroups.add(item.altGroup);
          const groupItems = day.items.filter((x) => x.altGroup === item.altGroup);
          const alreadyDone = groupItems.some((x) => isItemCompleted(x.id));
          if (!alreadyDone && groupItems.length > 0) {
            batchUpdates.push({ itemId: groupItems[0].id, completed: true, updatedAt: nowMs });
          }
        }
      } else {
        batchUpdates.push({ itemId: item.id, completed: true, updatedAt: nowMs });
      }
    });

    batchUpdates.forEach((u) => {
      state.logs[u.itemId] = { completed: u.completed, updatedAt: u.updatedAt };
    });
    saveLocalCache();
    renderAll();

    showToast(
      markAsDone
        ? `${day.dayName} (${day.displayDate}) complete!`
        : `${day.dayName} (${day.displayDate}) reset`
    );
    if (batchUpdates.length > 0) {
      await postWithAutoSync("/api/day-batch", { items: batchUpdates });
    }
  }

  async function saveDayNote(dayId, noteText) {
    const clean = (noteText || "").trim().slice(0, 500);
    const nowMs = Date.now();
    state.notes[dayId] = { note: clean, updatedAt: nowMs };
    saveLocalCache();
    showToast("Training log saved");
    await postWithAutoSync("/api/note", { dayId, note: clean, updatedAt: nowMs });
  }

  async function swapDaysInWeek(weekNum, dayIndexA, dayIndexB) {
    if (dayIndexA === dayIndexB) return;
    const wId = `w${weekNum}`;
    const order = getWeekDayOrder(weekNum);
    const idxA = dayIndexA - 1;
    const idxB = dayIndexB - 1;
    if (idxA < 0 || idxA >= 7 || idxB < 0 || idxB >= 7) return;

    const temp = order[idxA];
    order[idxA] = order[idxB];
    order[idxB] = temp;

    const nowMs = Date.now();
    state.swaps[wId] = { order, updatedAt: nowMs };
    swapPanelOpen = false;
    saveLocalCache();
    renderAll();

    const weekObj = DATA.weeks.find((w) => w.week === weekNum);
    const dayA = weekObj && weekObj.days.find((d) => d.dayIndex === dayIndexA);
    const dayB = weekObj && weekObj.days.find((d) => d.dayIndex === dayIndexB);
    showToast(
      dayA && dayB
        ? `Swapped ${dayA.shortDay} & ${dayB.shortDay} (Week ${weekNum})`
        : `Swapped routine in Week ${weekNum}`
    );

    await postWithAutoSync("/api/swap", { weekId: wId, order, updatedAt: nowMs });
  }

  async function resetWeekSwaps(weekNum) {
    const wId = `w${weekNum}`;
    const order = DEFAULT_DAY_ORDER.slice();
    const nowMs = Date.now();
    state.swaps[wId] = { order, updatedAt: nowMs };
    swapPanelOpen = false;
    saveLocalCache();
    renderAll();
    showToast(`Week ${weekNum} restored to default schedule`);
    await postWithAutoSync("/api/swap", { weekId: wId, order, updatedAt: nowMs });
  }

  // =========================================================================
  // Sidebar Drawer & View Navigation
  // =========================================================================
  function setSidebarOpen(isOpen) {
    const sidebar = document.getElementById("app-sidebar");
    const scrim = document.getElementById("drawer-scrim");
    const trigger = document.getElementById("btn-open-sidebar");
    if (sidebar) sidebar.classList.toggle("is-open", isOpen);
    if (scrim) scrim.classList.toggle("hidden", !isOpen);
    document.body.classList.toggle("drawer-open", Boolean(isOpen));
    if (trigger) trigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
  }

  function switchPage(targetId) {
    document.querySelectorAll(".page-view").forEach((section) => {
      section.classList.toggle("active", section.id === targetId);
    });
    document.querySelectorAll(".side-link").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-target") === targetId);
    });
    const mobileTitle = document.getElementById("mobile-page-title");
    if (mobileTitle) {
      mobileTitle.textContent = VIEW_TITLES[targetId] || "Target Half Marathon";
    }
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // =========================================================================
  // Collapsible Rest / Walk-Break Timer
  // =========================================================================
  function formatTimer(totalSec) {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function updateTimerUI() {
    const display = document.getElementById("timer-display");
    const btnToggle = document.getElementById("btn-timer-toggle");
    const card = document.getElementById("mini-timer-card");
    if (display) display.textContent = formatTimer(timerRemainingSec);
    if (btnToggle) btnToggle.textContent = timerIntervalId ? "Pause" : "Start";
    if (card) card.classList.toggle("is-running", Boolean(timerIntervalId));
  }

  function stopTimer() {
    if (timerIntervalId) {
      window.clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
    updateTimerUI();
  }

  function setupTimer() {
    document.querySelectorAll(".timer-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sec = Number(btn.getAttribute("data-seconds")) || 60;
        stopTimer();
        timerPresetSec = sec;
        timerRemainingSec = sec;
        document.querySelectorAll(".timer-preset-btn").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        updateTimerUI();
      });
    });

    const btnToggle = document.getElementById("btn-timer-toggle");
    if (btnToggle) {
      btnToggle.addEventListener("click", () => {
        if (timerIntervalId) {
          stopTimer();
          return;
        }
        if (timerRemainingSec <= 0) timerRemainingSec = timerPresetSec;
        timerIntervalId = window.setInterval(() => {
          timerRemainingSec = Math.max(0, timerRemainingSec - 1);
          updateTimerUI();
          if (timerRemainingSec === 0) {
            stopTimer();
            showToast("Timer complete — let's go!");
          }
        }, 1000);
        updateTimerUI();
      });
    }

    const btnReset = document.getElementById("btn-timer-reset");
    if (btnReset) {
      btnReset.addEventListener("click", () => {
        stopTimer();
        timerRemainingSec = timerPresetSec;
        updateTimerUI();
      });
    }
    updateTimerUI();
  }

  // =========================================================================
  // Interactive Pace Lab
  // =========================================================================
  function formatPaceSec(secPerKm) {
    const m = Math.floor(secPerKm / 60);
    const s = Math.round(secPerKm % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function formatDurationMins(totalSec) {
    const totalMins = Math.round(totalSec / 60);
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, "0")}m`;
    return `${mins} min`;
  }

  function renderPaceLab(easySecPerKm) {
    const readout = document.getElementById("pace-lab-readout");
    const grid = document.getElementById("pace-calc-grid");
    if (readout) readout.textContent = `${formatPaceSec(easySecPerKm)} /km`;
    if (!grid) return;
    grid.replaceChildren();

    const longLow = easySecPerKm + 30;
    const longHigh = easySecPerKm + 60;
    const longMid = easySecPerKm + 45;

    const tiles = [
      {
        label: "Long Run Pace",
        value: `${formatPaceSec(longLow)}–${formatPaceSec(longHigh)}`,
        sub: "/km (+30–60s slower)",
        highlight: false
      },
      {
        label: "16 km Peak Run",
        value: formatDurationMins(16 * longMid),
        sub: "Gel/banana @ 5, 10, 15 km",
        highlight: false
      },
      {
        label: "21.1 km Race Est.",
        value: `${formatDurationMins(21.1 * easySecPerKm)} – ${formatDurationMins(21.1 * longLow)}`,
        sub: "Steady finish window",
        highlight: true
      },
      {
        label: "Walk Break Cue",
        value: "1 min / 2–3 km",
        sub: "Fuel every 5 km from Wk 5",
        highlight: false
      }
    ];

    tiles.forEach((t) => {
      const card = document.createElement("div");
      card.className = "pace-calc-tile";
      if (t.highlight) card.classList.add("is-highlight");

      const lbl = document.createElement("span");
      lbl.className = "pace-calc-lbl";
      lbl.textContent = t.label;

      const val = document.createElement("span");
      val.className = "pace-calc-val";
      val.textContent = t.value;

      const sub = document.createElement("span");
      sub.className = "pace-calc-sub";
      sub.textContent = t.sub;

      card.appendChild(lbl);
      card.appendChild(val);
      card.appendChild(sub);
      grid.appendChild(card);
    });
  }

  function setupPaceLab() {
    const slider = document.getElementById("pace-slider");
    if (!slider) return;
    renderPaceLab(Number(slider.value) || 540);
    slider.addEventListener("input", () => {
      renderPaceLab(Number(slider.value) || 540);
    });
  }

  // =========================================================================
  // Renderers
  // =========================================================================
  function renderProgressAndSidebar() {
    const stats = computeOverallStats();
    const pct =
      stats.totalRequiredUnits > 0
        ? Math.min(100, Math.round((stats.doneRequiredUnits / stats.totalRequiredUnits) * 100))
        : 0;
    const diffDays = getRaceDaysDiff();

    // Sidebar Momentum Summary
    const sbCountdown = document.getElementById("sidebar-countdown");
    const sbPct = document.getElementById("sidebar-pct");
    const sbFill = document.getElementById("sidebar-progress-fill");
    const sbKm = document.getElementById("sidebar-km");
    const sbDays = document.getElementById("sidebar-days");
    const mobileSub = document.getElementById("mobile-countdown-sub");

    const countdownText =
      diffDays > 1
        ? `${diffDays} DAYS TO RACE`
        : diffDays === 1
        ? "TOMORROW IS RACE DAY"
        : diffDays === 0
        ? "RACE DAY • 21.1 KM!"
        : "RACE COMPLETED";

    if (sbCountdown) sbCountdown.textContent = countdownText;
    if (sbPct) sbPct.textContent = `${pct}%`;
    if (sbFill) sbFill.style.width = `${pct}%`;
    if (sbKm) sbKm.textContent = `${stats.completedKm} / ${stats.totalPlannedKm} km`;
    if (sbDays) sbDays.textContent = `${stats.doneDays} / ${stats.totalDays} days`;
    if (mobileSub) {
      mobileSub.textContent = diffDays > 0 ? `${diffDays} days to Jan 24` : "Race Day • 21.1 km";
    }

    // Progress & Stats Page (Stadium Track + Bento)
    const trackPath = document.getElementById("track-progress-path");
    if (trackPath) {
      const visualPct = pct === 0 ? 2 : pct;
      trackPath.style.strokeDashoffset = String(100 - visualPct);
    }

    const pctEl = document.getElementById("overall-progress-pct");
    if (pctEl) pctEl.textContent = `${pct}%`;

    const numEl = document.getElementById("race-countdown-num");
    const lblEl = document.getElementById("race-countdown-label");
    if (numEl && lblEl) {
      if (diffDays > 1) {
        numEl.textContent = String(diffDays);
        lblEl.textContent = "DAYS TO 21.1K";
      } else if (diffDays === 1) {
        numEl.textContent = "1";
        lblEl.textContent = "TOMORROW • 21.1K";
      } else if (diffDays === 0) {
        numEl.textContent = "GO!";
        lblEl.textContent = "RACE DAY • 21.1K";
      } else {
        numEl.textContent = "21.1";
        lblEl.textContent = "MISSION COMPLETE";
      }
    }

    const daysEl = document.getElementById("stat-days-done");
    const itemsEl = document.getElementById("stat-items-done");
    const kmEl = document.getElementById("stat-km-done");
    const kmTargetEl = document.getElementById("stat-km-target");
    const weeksEl = document.getElementById("stat-weeks-done");

    if (daysEl) daysEl.textContent = `${stats.doneDays} / ${stats.totalDays}`;
    if (itemsEl) itemsEl.textContent = `${stats.doneRequiredUnits} / ${stats.totalRequiredUnits}`;
    if (kmEl) kmEl.textContent = `${stats.completedKm} km`;
    if (kmTargetEl) kmTargetEl.textContent = `of ${stats.totalPlannedKm} km`;
    if (weeksEl) weeksEl.textContent = `${stats.fullWeeks} / ${stats.totalWeeks}`;
  }

  function renderWeekPills() {
    const container = document.getElementById("week-pills-container");
    if (!container) return;
    container.replaceChildren();

    DATA.weeks.forEach((w) => {
      const doneCount = w.days.filter((d) => getDayProgress(d).isComplete).length;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "week-pill";
      if (w.week === activeWeekNum) btn.classList.add("active");
      if (w.week === 4) btn.classList.add("is-easier");
      if (w.week === 6) btn.classList.add("is-peak");
      if (w.week === 7) btn.classList.add("is-race");

      const title = document.createElement("span");
      title.className = "week-pill-title";
      title.textContent = isWeekSwapped(w.week) ? `W${w.week}⇄` : `W${w.week}`;

      const meta = document.createElement("span");
      meta.className = "week-pill-meta";
      meta.textContent = w.tag ? w.badge : `${doneCount}/7`;

      btn.appendChild(title);
      btn.appendChild(meta);

      btn.addEventListener("click", () => {
        if (activeWeekNum !== w.week) swapPanelOpen = false;
        activeWeekNum = w.week;
        renderAll();
      });

      container.appendChild(btn);
    });
  }

  function renderTodayView() {
    const weekObj = DATA.weeks.find((w) => w.week === activeWeekNum) || DATA.weeks[0];
    const effectiveDays = getEffectiveDaysForWeek(weekObj);
    const dayObj =
      effectiveDays.find((d) => d.dayIndex === activeDayIndex) || effectiveDays[0];

    const phaseLabel = document.getElementById("today-week-phase-label");
    if (phaseLabel) {
      phaseLabel.textContent = `${weekObj.phase.period.toUpperCase()} • ${weekObj.runKmDisplay.toUpperCase()}`;
    }

    const weekDatesEl = document.getElementById("selected-week-dates");
    if (weekDatesEl) {
      weekDatesEl.textContent = `Week ${weekObj.week} • ${weekObj.dates}`;
    }

    // 7-Day Strip
    const dayTabsContainer = document.getElementById("day-tabs-container");
    if (dayTabsContainer) {
      dayTabsContainer.replaceChildren();
      effectiveDays.forEach((d) => {
        const prog = getDayProgress(d);
        const km = getDayRunKm(d);
        const meta = CATEGORY_META[d.category] || { short: "PLAN" };
        const badgeText = km > 0 ? `${km}K` : meta.short;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `day-tile status-${prog.status} cat-${d.category}`;
        if (d.dayIndex === activeDayIndex) btn.classList.add("active");

        const daySpan = document.createElement("span");
        daySpan.className = "day-tile-day";
        daySpan.textContent = d.isSwapped ? `${d.shortDay}⇄` : d.shortDay;

        const dateSpan = document.createElement("span");
        dateSpan.className = "day-tile-date";
        dateSpan.textContent = d.displayDate.split(" ")[1];

        const badgeSpan = document.createElement("span");
        badgeSpan.className = "day-tile-badge";
        badgeSpan.textContent = badgeText;

        const statusCircle = document.createElement("span");
        statusCircle.className = "day-tile-status";
        statusCircle.textContent = prog.status === "done" ? "✓" : "";

        btn.appendChild(daySpan);
        btn.appendChild(dateSpan);
        btn.appendChild(badgeSpan);
        btn.appendChild(statusCircle);

        btn.addEventListener("click", () => {
          if (activeDayIndex !== d.dayIndex) swapPanelOpen = false;
          activeDayIndex = d.dayIndex;
          renderAll();
        });

        dayTabsContainer.appendChild(btn);
      });
    }

    // Workout Stage Card
    const activeCard = document.getElementById("active-day-card");
    if (activeCard) activeCard.className = `workout-stage cat-${dayObj.category}`;

    const catMeta = CATEGORY_META[dayObj.category] || { pill: "SESSION" };
    const dayKm = getDayRunKm(dayObj);

    const dateBadge = document.getElementById("day-date-badge");
    const catPill = document.getElementById("day-category-pill");
    const swappedBadge = document.getElementById("day-swapped-badge");
    const titleEl = document.getElementById("day-title");
    const purposeEl = document.getElementById("day-purpose");
    const heroValEl = document.getElementById("stage-hero-value");
    const heroUnitEl = document.getElementById("stage-hero-unit");
    const timerCtxEl = document.getElementById("timer-context-label");

    if (dateBadge) dateBadge.textContent = `${dayObj.dayName.toUpperCase()} • ${dayObj.displayDate.toUpperCase()}`;
    if (catPill) catPill.textContent = catMeta.pill;
    if (swappedBadge) {
      if (dayObj.isSwapped) {
        swappedBadge.textContent = `⇄ From ${dayObj.originalShortDay}`;
        swappedBadge.classList.remove("hidden");
      } else {
        swappedBadge.textContent = "";
        swappedBadge.classList.add("hidden");
      }
    }
    if (titleEl) titleEl.textContent = dayObj.title;
    if (purposeEl) purposeEl.textContent = dayObj.purpose;

    if (heroValEl && heroUnitEl) {
      if (dayKm > 0) {
        heroValEl.textContent = `${dayKm} KM`;
        heroUnitEl.textContent = dayObj.duration;
      } else if (dayObj.category === "rest") {
        heroValEl.textContent = "REST";
        heroUnitEl.textContent = dayObj.duration;
      } else {
        heroValEl.textContent = dayObj.duration;
        heroUnitEl.textContent = dayObj.quickFacts[0] ? dayObj.quickFacts[0].value : "SESSION";
      }
    }

    if (timerCtxEl) {
      timerCtxEl.textContent =
        dayObj.category === "long" || dayObj.category === "race"
          ? "WALK-BREAK TIMER"
          : "SET REST TIMER";
    }

    // Contextual Week Whisper (only shown on special weeks/days)
    const whisper = document.getElementById("context-whisper");
    if (whisper) {
      whisper.className = "context-whisper hidden";
      if (weekObj.week === 4) {
        whisper.textContent = `${weekObj.phase.period}: ${weekObj.phase.goal}`;
        whisper.classList.remove("hidden");
        whisper.classList.add("is-easier");
      } else if (weekObj.week === 7) {
        whisper.textContent = `${weekObj.phase.period}: ${weekObj.phase.goal}`;
        whisper.classList.remove("hidden");
      } else if ((weekObj.week === 5 || weekObj.week === 6) && dayObj.category === "long") {
        whisper.textContent = "Fuelling Practice: Take a gel or banana + water/electrolytes every 5 km on today's long run.";
        whisper.classList.remove("hidden");
      }
    }

    // Matched Strava Run Strip on Today's Workout
    const stravaStrip = document.getElementById("strava-day-strip");
    if (stravaStrip) {
      stravaStrip.replaceChildren();
      const matchedRuns = getStravaRunsForDate(dayObj.isoDate);
      if (matchedRuns.length > 0) {
        stravaStrip.classList.remove("hidden");
        const totalKm = Math.round(
          matchedRuns.reduce((acc, r) => acc + (Number(r.distanceKm) || 0), 0) * 100
        ) / 100;
        const totalSec = matchedRuns.reduce((acc, r) => acc + (Number(r.movingTimeSec) || 0), 0);
        const firstRun = matchedRuns[0];

        const mainDiv = document.createElement("div");
        mainDiv.className = "strava-day-strip-main";

        const badge = document.createElement("span");
        badge.className = "strava-day-tag";
        badge.textContent = "STRAVA";

        const textSpan = document.createElement("span");
        const hrPart = firstRun.avgHr ? ` • Avg HR ${Math.round(firstRun.avgHr)} bpm` : "";
        textSpan.textContent = `${totalKm} km @ ${formatStravaPace(totalKm, totalSec)} (${formatDurationMins(totalSec)})${hrPart}`;

        mainDiv.appendChild(badge);
        mainDiv.appendChild(textSpan);
        stravaStrip.appendChild(mainDiv);

        if (firstRun.source === "oauth" && /^\d+$/.test(firstRun.activityId)) {
          const link = document.createElement("a");
          link.className = "strava-ext-link";
          link.href = `https://www.strava.com/activities/${firstRun.activityId}`;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "View on Strava ↗";
          stravaStrip.appendChild(link);
        }
      } else {
        stravaStrip.classList.add("hidden");
      }
    }

    // Matched Fitbit / Google Health Recovery Strip on Today's Workout
    const healthStrip = document.getElementById("health-day-strip");
    if (healthStrip) {
      healthStrip.replaceChildren();
      const dayMetric = getHealthMetricForDate(dayObj.isoDate);
      if (dayMetric) {
        const baselineRhr = getAverageRhrBaseline();
        const readiness = evaluateReadiness(dayMetric, baselineRhr);
        healthStrip.className = "health-day-strip";
        if (readiness.level === "caution") healthStrip.classList.add("is-caution");

        const mainDiv = document.createElement("div");
        mainDiv.className = "strava-day-strip-main";

        const badge = document.createElement("span");
        badge.className = "health-day-tag";
        badge.textContent = "FITBIT";

        const parts = [];
        if (dayMetric.sleepMin != null) parts.push(`Sleep ${formatSleepMin(dayMetric.sleepMin)}`);
        if (dayMetric.rhrBpm != null) parts.push(`RHR ${Math.round(dayMetric.rhrBpm)} bpm`);
        if (dayMetric.hrvMs != null) parts.push(`HRV ${Math.round(dayMetric.hrvMs)} ms`);
        if (dayMetric.steps != null) parts.push(`${dayMetric.steps.toLocaleString()} steps`);
        if (dayMetric.caloriesBurned != null) parts.push(`${dayMetric.caloriesBurned.toLocaleString()} kcal`);
        if (dayMetric.proteinG != null) parts.push(`Protein ${Math.round(dayMetric.proteinG)}g`);
        if (dayMetric.weightKg != null) parts.push(`${dayMetric.weightKg} kg`);

        const textSpan = document.createElement("span");
        textSpan.textContent = parts.join(" • ");

        mainDiv.appendChild(badge);
        mainDiv.appendChild(textSpan);

        const rChip = document.createElement("span");
        rChip.className = `readiness-chip readiness-${readiness.level}`;
        rChip.textContent = readiness.note;

        healthStrip.appendChild(mainDiv);
        healthStrip.appendChild(rChip);
      } else {
        healthStrip.className = "health-day-strip hidden";
      }
    }

    // Collapsible Timer Toggle
    const btnToggleTimer = document.getElementById("btn-toggle-timer");
    const timerDrawer = document.getElementById("timer-drawer");
    if (btnToggleTimer && timerDrawer) {
      btnToggleTimer.setAttribute("aria-expanded", timerPanelOpen ? "true" : "false");
      btnToggleTimer.classList.toggle("active", timerPanelOpen);
      timerDrawer.classList.toggle("hidden", !timerPanelOpen);
      btnToggleTimer.onclick = () => {
        timerPanelOpen = !timerPanelOpen;
        if (timerPanelOpen) swapPanelOpen = false;
        renderTodayView();
      };
    }

    // Collapsible Swap Toggle
    const btnSwapRoutine = document.getElementById("btn-swap-routine");
    const swapPanel = document.getElementById("swap-routine-panel");
    const swapPanelTitle = document.getElementById("swap-panel-title");
    const btnResetWeekSwaps = document.getElementById("btn-reset-week-swaps");
    const btnCloseSwapPanel = document.getElementById("btn-close-swap-panel");
    const swapDaysGrid = document.getElementById("swap-days-grid");

    if (btnSwapRoutine) {
      btnSwapRoutine.setAttribute("aria-expanded", swapPanelOpen ? "true" : "false");
      btnSwapRoutine.classList.toggle("active", swapPanelOpen);
      btnSwapRoutine.onclick = () => {
        swapPanelOpen = !swapPanelOpen;
        if (swapPanelOpen) timerPanelOpen = false;
        renderTodayView();
      };
    }
    if (swapPanel) swapPanel.classList.toggle("hidden", !swapPanelOpen);
    if (swapPanelTitle) {
      swapPanelTitle.textContent = `Swap ${dayObj.dayName} (${dayObj.calendarLabel}) with another day in Week ${weekObj.week}:`;
    }
    if (btnResetWeekSwaps) {
      btnResetWeekSwaps.classList.toggle("hidden", !isWeekSwapped(weekObj.week));
      btnResetWeekSwaps.onclick = () => resetWeekSwaps(weekObj.week);
    }
    if (btnCloseSwapPanel) {
      btnCloseSwapPanel.onclick = () => {
        swapPanelOpen = false;
        renderTodayView();
      };
    }
    if (swapDaysGrid && swapPanelOpen) {
      swapDaysGrid.replaceChildren();
      effectiveDays.forEach((otherDay) => {
        if (otherDay.dayIndex === dayObj.dayIndex) return;
        const optBtn = document.createElement("button");
        optBtn.type = "button";
        optBtn.className = "swap-day-option";

        const optTop = document.createElement("div");
        optTop.className = "swap-opt-top";

        const optDay = document.createElement("span");
        optDay.className = "swap-opt-day";
        optDay.textContent = `${otherDay.shortDay}, ${otherDay.displayDate}`;

        const optBadge = document.createElement("span");
        optBadge.className = "swap-opt-badge";
        optBadge.textContent = otherDay.isSwapped ? `Orig: ${otherDay.originalShortDay}` : "⇄ Swap";

        optTop.appendChild(optDay);
        optTop.appendChild(optBadge);

        const optRoutine = document.createElement("div");
        optRoutine.className = "swap-opt-routine";
        optRoutine.textContent = otherDay.calendarLabel;

        optBtn.appendChild(optTop);
        optBtn.appendChild(optRoutine);
        optBtn.addEventListener("click", () => {
          swapDaysInWeek(weekObj.week, dayObj.dayIndex, otherDay.dayIndex);
        });
        swapDaysGrid.appendChild(optBtn);
      });
    }

    // Progress & Complete Button
    const dayProg = getDayProgress(dayObj);
    const btnCompleteDay = document.getElementById("btn-complete-day");
    const dayFill = document.getElementById("day-progress-fill");
    const dayLabel = document.getElementById("day-progress-label");
    const completeBanner = document.getElementById("day-complete-banner");
    const completeText = document.getElementById("day-complete-text");

    if (btnCompleteDay) {
      btnCompleteDay.textContent = dayProg.isComplete ? "✓ Done (Reset)" : "Complete Day";
      btnCompleteDay.classList.toggle("all-done", dayProg.isComplete);
      btnCompleteDay.onclick = () => toggleEntireDay(dayObj);
    }

    if (dayFill) {
      const pct =
        dayProg.requiredUnits > 0
          ? Math.min(100, Math.round((dayProg.completedUnits / dayProg.requiredUnits) * 100))
          : 0;
      dayFill.style.width = `${pct}%`;
    }
    if (dayLabel) dayLabel.textContent = `${dayProg.completedUnits} of ${dayProg.requiredUnits} done`;
    if (completeBanner && completeText) {
      completeBanner.classList.toggle("hidden", !dayProg.isComplete);
      completeText.textContent =
        dayObj.category === "race"
          ? "21.1 KM FINISHED! Congratulations on completing Target Half Marathon!"
          : `${dayObj.dayName} complete — great consistency!`;
    }

    // Checklist Items
    const listContainer = document.getElementById("exercise-list-container");
    if (listContainer) {
      listContainer.replaceChildren();
      let prevAltGroup = null;

      dayObj.items.forEach((item) => {
        if (item.altGroup && prevAltGroup === item.altGroup) {
          const orDiv = document.createElement("div");
          orDiv.className = "or-divider-badge";
          orDiv.textContent = "— OR —";
          listContainer.appendChild(orDiv);
        }
        prevAltGroup = item.altGroup || null;

        const done = isItemCompleted(item.id);
        const itemBtn = document.createElement("button");
        itemBtn.type = "button";
        itemBtn.className = `exercise-item type-${item.type}`;
        if (done) itemBtn.classList.add("done");
        itemBtn.setAttribute("aria-pressed", done ? "true" : "false");

        const checkCircle = document.createElement("div");
        checkCircle.className = "exercise-check-circle";
        checkCircle.textContent = "✓";

        const bodyDiv = document.createElement("div");
        bodyDiv.className = "exercise-body";

        const topLine = document.createElement("div");
        topLine.className = "exercise-top-line";

        const nameSpan = document.createElement("span");
        nameSpan.className = "exercise-name";
        nameSpan.textContent = item.name;

        const recBadge = document.createElement("span");
        recBadge.className = "exercise-rec-badge";
        recBadge.textContent = item.recommended;

        topLine.appendChild(nameSpan);
        topLine.appendChild(recBadge);

        const detailP = document.createElement("p");
        detailP.className = "exercise-detail";
        detailP.textContent = item.detail;

        bodyDiv.appendChild(topLine);
        bodyDiv.appendChild(detailP);

        itemBtn.appendChild(checkCircle);
        itemBtn.appendChild(bodyDiv);

        itemBtn.addEventListener("click", () => toggleExerciseItem(item, dayObj));
        listContainer.appendChild(itemBtn);
      });
    }

    // Note Input + Quick Feel Chips
    const noteInput = document.getElementById("day-note-input");
    const btnSaveNote = document.getElementById("btn-save-note");
    if (noteInput) {
      const savedNote = state.notes[dayObj.id] ? state.notes[dayObj.id].note : "";
      if (document.activeElement !== noteInput) noteInput.value = savedNote;
      noteInput.onkeydown = (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          saveDayNote(dayObj.id, noteInput.value);
        }
      };
    }
    if (btnSaveNote && noteInput) {
      btnSaveNote.onclick = () => saveDayNote(dayObj.id, noteInput.value);
    }

    document.querySelectorAll(".feel-chip").forEach((chip) => {
      chip.onclick = () => {
        if (!noteInput) return;
        const tag = chip.getAttribute("data-tag") || "";
        const current = noteInput.value.trim();
        noteInput.value = (current ? `${current} • ${tag}` : tag).slice(0, 500);
        saveDayNote(dayObj.id, noteInput.value);
      };
    });
  }

  function renderVolumeChart() {
    const chart = document.getElementById("volume-chart-container");
    if (!chart) return;
    chart.replaceChildren();
    const maxKm = Math.max(...DATA.weeks.map((w) => w.runKm), 1);

    DATA.weeks.forEach((w) => {
      const stravaKm = getStravaKmForWeek(w);
      const col = document.createElement("button");
      col.type = "button";
      col.className = "vol-bar-col";
      if (w.week === activeWeekNum) col.classList.add("is-active");
      if (w.week === 4) col.classList.add("is-easier");
      if (w.week === 6) col.classList.add("is-peak");
      if (w.week === DATA.weeks.length) col.classList.add("is-race");
      col.title =
        stravaKm > 0
          ? `Week ${w.week} (${w.dates}): Planned ${w.runKm} km | Strava ${stravaKm} km`
          : `Week ${w.week} (${w.dates}): ${w.runKmDisplay}`;

      const kmLabel = document.createElement("span");
      kmLabel.className = "vol-bar-km";
      kmLabel.textContent = stravaKm > 0 ? `${stravaKm}/${w.runKm}` : `${w.runKm}`;

      const barTrack = document.createElement("div");
      barTrack.className = "vol-bar-track";

      const barFill = document.createElement("div");
      barFill.className = "vol-bar-fill";
      barFill.style.height = `${Math.max(18, Math.round((w.runKm / maxKm) * 100))}%`;
      barTrack.appendChild(barFill);

      if (stravaKm > 0) {
        const actualFill = document.createElement("div");
        actualFill.className = "vol-bar-actual";
        const actualPct = Math.min(100, Math.max(8, Math.round((stravaKm / maxKm) * 100)));
        actualFill.style.height = `${actualPct}%`;
        barTrack.appendChild(actualFill);
      }

      const wkLabel = document.createElement("span");
      wkLabel.className = "vol-bar-wk";
      wkLabel.textContent = w.week === DATA.weeks.length ? "RACE" : `W${w.week}`;

      col.appendChild(kmLabel);
      col.appendChild(barTrack);
      col.appendChild(wkLabel);

      col.addEventListener("click", () => {
        activeWeekNum = w.week;
        activeDayIndex = 1;
        switchPage("view-today");
        renderAll();
      });

      chart.appendChild(col);
    });
  }

  function renderScheduleView() {
    const container = document.getElementById("calendar-weeks-container");
    if (!container) return;
    container.replaceChildren();

    DATA.weeks.forEach((w) => {
      const effectiveDays = getEffectiveDaysForWeek(w);
      const card = document.createElement("div");
      card.className = "cal-week-card";
      if (w.week === 7) card.classList.add("is-race-week");

      const header = document.createElement("div");
      header.className = "cal-week-header";

      const titleWrap = document.createElement("div");
      titleWrap.className = "cal-week-title-wrap";

      const title = document.createElement("h3");
      title.className = "cal-week-title";
      title.textContent = `Week ${w.week}: ${w.dates}`;
      titleWrap.appendChild(title);

      if (w.tag) {
        const chip = document.createElement("span");
        chip.className = "cal-phase-chip";
        if (w.week === 4) chip.classList.add("chip-easier");
        else if (w.week === 5) chip.classList.add("chip-fuel");
        else if (w.week === 6) chip.classList.add("chip-peak");
        else if (w.week === 7) chip.classList.add("chip-race");
        chip.textContent = w.tag;
        titleWrap.appendChild(chip);
      }

      const badges = document.createElement("div");
      badges.className = "cal-week-badges";

      if (isWeekSwapped(w.week)) {
        const swapBadge = document.createElement("span");
        swapBadge.className = "cal-badge-swapped";
        swapBadge.textContent = "⇄ Swapped";
        badges.appendChild(swapBadge);
      }

      const kmBadge = document.createElement("span");
      kmBadge.className = "cal-badge-km";
      kmBadge.textContent = w.runKmDisplay;

      const doneDaysCount = effectiveDays.filter((d) => getDayProgress(d).isComplete).length;
      const doneBadge = document.createElement("span");
      doneBadge.className = "cal-badge-done";
      doneBadge.textContent = `${doneDaysCount}/7 days`;

      badges.appendChild(kmBadge);
      badges.appendChild(doneBadge);
      header.appendChild(titleWrap);
      header.appendChild(badges);

      const grid = document.createElement("div");
      grid.className = "cal-days-grid";

      effectiveDays.forEach((d) => {
        const prog = getDayProgress(d);
        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = `cal-day-cell ${prog.status} cat-${d.category}`;

        const top = document.createElement("div");
        top.className = "cal-day-top";

        const daySpan = document.createElement("span");
        daySpan.textContent = d.isSwapped
          ? `${d.shortDay} • ${d.displayDate} (⇄${d.originalShortDay})`
          : `${d.shortDay} • ${d.displayDate}`;

        const statusSpan = document.createElement("span");
        statusSpan.className = "cal-day-status";
        statusSpan.textContent =
          prog.status === "done"
            ? "✓"
            : prog.status === "partial"
            ? `${prog.completedUnits}/${prog.requiredUnits}`
            : "";

        top.appendChild(daySpan);
        top.appendChild(statusSpan);

        const label = document.createElement("div");
        label.className = "cal-day-label";
        label.textContent = d.calendarLabel;

        cell.appendChild(top);
        cell.appendChild(label);

        cell.addEventListener("click", () => {
          swapPanelOpen = false;
          activeWeekNum = w.week;
          activeDayIndex = d.dayIndex;
          switchPage("view-today");
          renderAll();
        });

        grid.appendChild(cell);
      });

      card.appendChild(header);
      card.appendChild(grid);
      container.appendChild(card);
    });
  }

  function renderGymTemplates() {
    const strengthContainer = document.getElementById("guide-strength-sessions");
    if (!strengthContainer) return;
    strengthContainer.replaceChildren();

    Object.entries(DATA.strengthTemplates).forEach(([key, tpl]) => {
      const isSkippedTaper = key === "gymC" && activeGymPreviewMode === "taper";
      const box = document.createElement("div");
      box.className = "strength-template-box";
      if (isSkippedTaper) box.classList.add("is-skipped");

      const hdr = document.createElement("div");
      hdr.className = "strength-template-header";

      const h3 = document.createElement("h3");
      h3.className = "strength-template-title";
      h3.textContent = tpl.title;

      const durPill = document.createElement("span");
      durPill.className = "guide-row-pill";
      durPill.textContent = isSkippedTaper
        ? "SKIPPED IN WK 7"
        : activeGymPreviewMode === "cut"
        ? tpl.volumeCutback || "2 Sets • Deload"
        : activeGymPreviewMode === "taper"
        ? tpl.volumeTaper || "Light Taper"
        : tpl.duration;

      hdr.appendChild(h3);
      hdr.appendChild(durPill);
      box.appendChild(hdr);

      const sub = document.createElement("p");
      sub.className = "strength-template-sub";
      sub.textContent = isSkippedTaper
        ? "Skip Gym C on Saturday of Week 7 — take full rest or an easy 15-minute walk so your legs are fresh for Sunday's 21.1 km!"
        : tpl.subtitle;
      box.appendChild(sub);

      if (!isSkippedTaper) {
        tpl.exercises.forEach((ex) => {
          const row = document.createElement("div");
          row.className = "strength-ex-row";

          const nameSpan = document.createElement("span");
          nameSpan.textContent = ex.name;

          const setsSpan = document.createElement("span");
          setsSpan.className = "strength-ex-sets";
          setsSpan.textContent =
            activeGymPreviewMode === "cut"
              ? ex.cut
              : activeGymPreviewMode === "taper"
              ? ex.taper
              : ex.std;

          row.appendChild(nameSpan);
          row.appendChild(setsSpan);
          box.appendChild(row);
        });
      }

      strengthContainer.appendChild(box);
    });
  }

  function renderReferenceViews() {
    const whyEl = document.getElementById("guide-why-structure");
    if (whyEl && !whyEl.textContent) whyEl.textContent = DATA.meta.whyStructure;

    const effEl = document.getElementById("guide-strength-effort");
    if (effEl && !effEl.textContent) effEl.textContent = `Key Effort Rule: ${DATA.meta.strengthEffort}`;

    renderGymTemplates();

    const adjContainer = document.getElementById("guide-adjustments-list");
    if (adjContainer && adjContainer.childElementCount === 0 && DATA.adjustments) {
      DATA.adjustments.forEach((adj) => {
        const card = document.createElement("div");
        card.className = `rule-card sev-${adj.severity || "info"}`;

        const top = document.createElement("div");
        top.className = "guide-row-top";

        const title = document.createElement("span");
        title.className = "guide-row-title";
        title.textContent = adj.title;

        const pill = document.createElement("span");
        pill.className = "guide-row-pill";
        pill.textContent = adj.tag;

        top.appendChild(title);
        top.appendChild(pill);

        const sub = document.createElement("p");
        sub.className = "guide-row-sub";
        sub.textContent = adj.rule;

        card.appendChild(top);
        card.appendChild(sub);
        adjContainer.appendChild(card);
      });
    }

    const structContainer = document.getElementById("guide-weekly-structure");
    if (structContainer && structContainer.childElementCount === 0) {
      DATA.weeklyStructure.forEach((row) => {
        const item = document.createElement("div");
        item.className = "guide-row-item";

        const top = document.createElement("div");
        top.className = "guide-row-top";

        const title = document.createElement("span");
        title.className = "guide-row-title";
        title.textContent = `${row.day} — ${row.training}`;

        const pill = document.createElement("span");
        pill.className = "guide-row-pill";
        pill.textContent = row.time;

        top.appendChild(title);
        top.appendChild(pill);

        const sub = document.createElement("p");
        sub.className = "guide-row-sub";
        sub.textContent = row.purpose;

        item.appendChild(top);
        item.appendChild(sub);
        structContainer.appendChild(item);
      });
    }

    const paceContainer = document.getElementById("guide-pace-list");
    if (paceContainer && paceContainer.childElementCount === 0) {
      DATA.paceGuide.forEach((p) => {
        const item = document.createElement("div");
        item.className = "guide-row-item";

        const top = document.createElement("div");
        top.className = "guide-row-top";

        const title = document.createElement("span");
        title.className = "guide-row-title";
        title.textContent = `${p.type}: ${p.pace}`;

        const pill = document.createElement("span");
        pill.className = "guide-row-pill";
        pill.textContent = p.tag;

        top.appendChild(title);
        top.appendChild(pill);

        const sub = document.createElement("p");
        sub.className = "guide-row-sub";
        sub.textContent = p.rule;

        item.appendChild(top);
        item.appendChild(sub);
        paceContainer.appendChild(item);
      });
    }

    const tableWrap = document.getElementById("guide-mileage-table");
    if (tableWrap && tableWrap.childElementCount === 0) {
      const table = document.createElement("table");
      table.className = "mileage-table";

      const thead = document.createElement("thead");
      const hRow = document.createElement("tr");
      ["Week", "Dates", "Tue Run", "Thu Run", "Sun Long Run", "Total"].forEach((colText) => {
        const th = document.createElement("th");
        th.textContent = colText;
        hRow.appendChild(th);
      });
      thead.appendChild(hRow);
      table.appendChild(thead);

      const tbody = document.createElement("tbody");
      DATA.weeks.forEach((w) => {
        const tr = document.createElement("tr");
        if (w.week === 4) tr.className = "row-easier";
        if (w.week === 6) tr.className = "row-peak";
        if (w.week === 7) tr.className = "row-race";

        const weekText = w.tag ? `${w.week} (${w.tag.toLowerCase()})` : `${w.week}`;
        const cells = [
          weekText,
          w.dates,
          `${w.tueKm} km`,
          w.thuLabel,
          w.week === 7 ? "Race: 21.1 km" : `${w.sunKm} km`,
          w.week === 7 ? "29.1 km" : `${w.runKm} km`
        ];
        cells.forEach((val, idx) => {
          const td = document.createElement("td");
          if (idx === cells.length - 1) td.className = "mileage-total-cell";
          td.textContent = val;
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      tableWrap.appendChild(table);
    }

    const phasesContainer = document.getElementById("guide-phases-list");
    if (phasesContainer && phasesContainer.childElementCount === 0) {
      DATA.phases.forEach((ph) => {
        const item = document.createElement("div");
        item.className = "guide-row-item";

        const top = document.createElement("div");
        top.className = "guide-row-top";

        const title = document.createElement("span");
        title.className = "guide-row-title";
        title.textContent = ph.period;

        const pill = document.createElement("span");
        pill.className = "guide-row-pill";
        pill.textContent = ph.gym;

        top.appendChild(title);
        top.appendChild(pill);

        const sub = document.createElement("p");
        sub.className = "guide-row-sub";
        sub.textContent = ph.goal;

        item.appendChild(top);
        item.appendChild(sub);
        phasesContainer.appendChild(item);
      });
    }
  }

  function setupBackupHandlers() {
    const btnExport = document.getElementById("btn-export-json");
    const inputImport = document.getElementById("input-import-json");

    if (btnExport) {
      btnExport.addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(state, null, 2)], {
          type: "application/json"
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `target-half-marathon-backup-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast("Backup exported");
      });
    }

    if (inputImport) {
      inputImport.addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (ev) => {
          try {
            const imported = JSON.parse(String(ev.target.result));
            if (imported && typeof imported === "object") {
              if (imported.logs && typeof imported.logs === "object") Object.assign(state.logs, imported.logs);
              if (imported.notes && typeof imported.notes === "object") Object.assign(state.notes, imported.notes);
              if (imported.swaps && typeof imported.swaps === "object") Object.assign(state.swaps, imported.swaps);
              saveLocalCache();
              renderAll();
              await syncWithServer();
              showToast("Progress imported & synced!");
            }
          } catch (_err) {
            showToast("Invalid backup JSON file");
          }
        };
        reader.readAsText(file);
      });
    }
  }

  function applyTheme(theme) {
    const normalized = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", normalized);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", normalized === "light" ? "#f4f2ec" : "#090a0d");
    }
    const btnTheme = document.getElementById("btn-theme-toggle");
    if (btnTheme) {
      btnTheme.textContent = normalized === "light" ? "☾ Dark" : "☀ Light";
    }
    const btnDark = document.getElementById("btn-theme-dark");
    const btnLight = document.getElementById("btn-theme-light");
    if (btnDark) btnDark.classList.toggle("pill-btn-accent", normalized === "dark");
    if (btnLight) btnLight.classList.toggle("pill-btn-accent", normalized === "light");

    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, normalized);
    } catch (_err) {
      // Ignore
    }
  }

  function setupThemeToggle() {
    let savedTheme = "dark";
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === "light" || stored === "dark") savedTheme = stored;
    } catch (_err) {
      // Ignore
    }
    applyTheme(savedTheme);

    const btnTheme = document.getElementById("btn-theme-toggle");
    if (btnTheme) {
      btnTheme.addEventListener("click", () => {
        const current = document.documentElement.getAttribute("data-theme") || "dark";
        const next = current === "light" ? "dark" : "light";
        applyTheme(next);
        showToast(`${next === "light" ? "Alabaster Light" : "Carbon Dark"} theme`);
      });
    }

    const btnDark = document.getElementById("btn-theme-dark");
    const btnLight = document.getElementById("btn-theme-light");
    if (btnDark) {
      btnDark.addEventListener("click", () => {
        applyTheme("dark");
        showToast("Carbon Dark theme");
      });
    }
    if (btnLight) {
      btnLight.addEventListener("click", () => {
        applyTheme("light");
        showToast("Alabaster Light theme");
      });
    }
  }

  function setupGymModeSwitch() {
    const sw = document.getElementById("gym-mode-switch");
    if (!sw) return;
    sw.querySelectorAll(".mode-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeGymPreviewMode = btn.getAttribute("data-mode") || "std";
        sw.querySelectorAll(".mode-pill").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        renderGymTemplates();
      });
    });
  }

  function jumpToToday() {
    const cur = detectCurrentProgramDay();
    activeWeekNum = cur.week;
    activeDayIndex = cur.dayIndex;
    switchPage("view-today");
    renderAll();
    showToast(
      cur.isExactMatch
        ? "Jumped to Today's session"
        : `Plan starts Dec 7 — showing Week ${cur.week}, Day ${cur.dayIndex}`
    );
  }

  // =========================================================================
  // Strava OAuth Status, Live Sync, CSV Import & Auto-Match
  // =========================================================================
  async function fetchStravaStatus() {
    try {
      const res = await window.fetch("/api/strava/status", {
        method: "GET",
        credentials: "same-origin"
      });
      if (!res.ok) return;
      const payload = await res.json();
      if (payload.csrfToken) csrfToken = payload.csrfToken;
      stravaState.configured = Boolean(payload.configured);
      stravaState.connected = Boolean(payload.connected);
      stravaState.athleteName = payload.athleteName || "";
      stravaState.lastSyncedAt = Number(payload.lastSyncedAt) || 0;
      stravaState.callbackDomain = payload.callbackDomain || "127.0.0.1";
      if (Array.isArray(payload.activities)) {
        stravaState.activities = payload.activities;
      }
      renderAll();
    } catch (_err) {
      // Ignore offline errors
    }
  }

  async function triggerStravaLiveSync() {
    try {
      showToast("Syncing runs from Strava...");
      if (!csrfToken) await syncWithServer();
      const res = await window.fetch("/api/strava/sync", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken
        },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Strava sync failed");
        return;
      }
      if (Array.isArray(data.activities)) {
        stravaState.activities = data.activities;
      }
      if (data.lastSyncedAt) {
        stravaState.lastSyncedAt = data.lastSyncedAt;
      }
      renderAll();
      showToast(`Synced ${data.syncedCount || 0} Strava runs!`);
    } catch (_err) {
      showToast("Could not reach server for Strava sync");
    }
  }

  async function autoCheckMatchedPlanRuns() {
    const nowMs = Date.now();
    const batchUpdates = [];
    DATA.weeks.forEach((w) => {
      w.days.forEach((d) => {
        const runs = getStravaRunsForDate(d.isoDate);
        if (runs.length === 0) return;
        d.items.forEach((item) => {
          if (item.km && !isItemCompleted(item.id)) {
            batchUpdates.push({ itemId: item.id, completed: true, updatedAt: nowMs });
          }
        });
      });
    });

    if (batchUpdates.length === 0) {
      showToast("All matched plan runs are already checked!");
      return;
    }

    batchUpdates.forEach((u) => {
      state.logs[u.itemId] = { completed: u.completed, updatedAt: u.updatedAt };
    });
    saveLocalCache();
    renderAll();
    await postWithAutoSync("/api/day-batch", { items: batchUpdates });
    showToast(`Auto-checked ${batchUpdates.length} matched plan run(s)!`);
  }

  async function disconnectStrava(clearActivities) {
    try {
      if (!csrfToken) await syncWithServer();
      const res = await window.fetch("/api/strava/disconnect", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken
        },
        body: JSON.stringify({ clearActivities: Boolean(clearActivities) })
      });
      if (!res.ok) {
        showToast("Could not update Strava connection");
        return;
      }
      const data = await res.json();
      stravaState.connected = false;
      stravaState.athleteName = "";
      stravaState.lastSyncedAt = 0;
      if (Array.isArray(data.activities)) {
        stravaState.activities = data.activities;
      }
      renderAll();
      showToast(clearActivities ? "Cleared synced Strava runs" : "Disconnected Strava");
    } catch (_err) {
      showToast("Network error updating Strava");
    }
  }

  function renderStravaView() {
    const sideBadge = document.getElementById("sidebar-strava-badge");
    const heading = document.getElementById("strava-status-heading");
    const pill = document.getElementById("strava-status-pill");
    const copy = document.getElementById("strava-status-copy");
    const oauthActions = document.getElementById("strava-oauth-actions");
    const headerActions = document.getElementById("strava-header-actions");
    const setupBox = document.getElementById("strava-setup-box");
    const callbackDom = document.getElementById("strava-callback-domain");
    const blockKmEl = document.getElementById("strava-block-km");
    const blockRunsEl = document.getElementById("strava-block-runs");
    const allKmEl = document.getElementById("strava-all-km");
    const allRunsEl = document.getElementById("strava-all-runs");
    const clearBtn = document.getElementById("btn-clear-strava");
    const feedCount = document.getElementById("strava-feed-count");
    const runsList = document.getElementById("strava-runs-list");

    const allRuns = stravaState.activities || [];
    const blockRuns = getStravaBlockRuns();
    const blockKm = Math.round(
      blockRuns.reduce((s, r) => s + (Number(r.distanceKm) || 0), 0) * 10
    ) / 10;
    const allKm = Math.round(
      allRuns.reduce((s, r) => s + (Number(r.distanceKm) || 0), 0) * 10
    ) / 10;

    if (sideBadge) {
      const showLive = stravaState.connected || blockRuns.length > 0;
      sideBadge.classList.toggle("hidden", !showLive);
      sideBadge.textContent = stravaState.connected ? "LIVE" : `${blockKm}K`;
    }

    if (callbackDom) callbackDom.textContent = stravaState.callbackDomain;
    if (blockKmEl) blockKmEl.textContent = `${blockKm} km`;
    if (blockRunsEl) blockRunsEl.textContent = `${blockRuns.length} run${blockRuns.length === 1 ? "" : "s"} in Dec 7–Jan 24`;
    if (allKmEl) allKmEl.textContent = `${allKm} km`;
    if (allRunsEl) allRunsEl.textContent = `${allRuns.length} synced run${allRuns.length === 1 ? "" : "s"}`;
    if (clearBtn) clearBtn.classList.toggle("hidden", allRuns.length === 0);
    if (feedCount) feedCount.textContent = `${allRuns.length} run${allRuns.length === 1 ? "" : "s"}`;

    if (oauthActions) oauthActions.replaceChildren();
    if (headerActions) headerActions.replaceChildren();

    if (stravaState.connected) {
      if (heading) heading.textContent = `Connected as ${stravaState.athleteName || "Runner"}`;
      if (pill) {
        pill.textContent = "Connected";
        pill.classList.add("is-connected");
      }
      if (copy) {
        const lastTxt = stravaState.lastSyncedAt
          ? `Last synced ${new Date(stravaState.lastSyncedAt).toLocaleString()}.`
          : "Connected and ready to sync.";
        copy.textContent = `${lastTxt} Your real Strava run distances automatically update your 7-week Run Volume and Mileage Ramp chart.`;
      }
      if (setupBox) setupBox.classList.add("hidden");

      if (oauthActions) {
        const syncBtn = document.createElement("button");
        syncBtn.type = "button";
        syncBtn.className = "pill-btn pill-btn-strava";
        syncBtn.textContent = "↻ Sync Strava Now";
        syncBtn.addEventListener("click", triggerStravaLiveSync);

        const matchBtn = document.createElement("button");
        matchBtn.type = "button";
        matchBtn.className = "pill-btn";
        matchBtn.textContent = "✓ Auto-Check Matched Runs";
        matchBtn.addEventListener("click", autoCheckMatchedPlanRuns);

        const discBtn = document.createElement("button");
        discBtn.type = "button";
        discBtn.className = "pill-btn";
        discBtn.textContent = "Disconnect";
        discBtn.addEventListener("click", () => disconnectStrava(false));

        oauthActions.appendChild(syncBtn);
        oauthActions.appendChild(matchBtn);
        oauthActions.appendChild(discBtn);
      }
    } else if (stravaState.configured) {
      if (heading) heading.textContent = "Ready to Connect Strava";
      if (pill) {
        pill.textContent = "Ready";
        pill.classList.remove("is-connected");
      }
      if (copy) {
        copy.textContent =
          "Strava API credentials are configured on the server. Click below to authorize read-only access to your runs.";
      }
      if (setupBox) setupBox.classList.add("hidden");

      if (oauthActions) {
        const connectLink = document.createElement("a");
        connectLink.className = "pill-btn pill-btn-strava";
        connectLink.href = "/api/strava/connect";
        connectLink.textContent = "Connect with Strava ↗";
        oauthActions.appendChild(connectLink);
      }
    } else {
      if (heading) heading.textContent = "Connect via Strava API or CSV Export";
      if (pill) {
        pill.textContent = "Setup Needed";
        pill.classList.remove("is-connected");
      }
      if (copy) {
        copy.textContent =
          "Set STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET on the server for one-click live sync, or upload your Strava activities.csv below right now.";
      }
      if (setupBox) setupBox.classList.remove("hidden");
    }

    if (headerActions && blockRuns.length > 0 && !stravaState.connected) {
      const matchBtn = document.createElement("button");
      matchBtn.type = "button";
      matchBtn.className = "pill-btn pill-btn-accent";
      matchBtn.textContent = "✓ Auto-Check Matched Runs";
      matchBtn.addEventListener("click", autoCheckMatchedPlanRuns);
      headerActions.appendChild(matchBtn);
    }

    if (runsList) {
      runsList.replaceChildren();
      if (allRuns.length === 0) {
        const empty = document.createElement("p");
        empty.className = "strava-empty";
        empty.textContent =
          "No Strava runs synced yet. Connect Strava above or upload your activities.csv export to automatically populate your actual run volume.";
        runsList.appendChild(empty);
      } else {
        allRuns.slice(0, 40).forEach((run) => {
          const inBlock =
            run.startDate >= DATA.meta.startDate && run.startDate <= DATA.meta.raceDate;
          const row = document.createElement("div");
          row.className = "strava-run-row";
          if (inBlock) row.classList.add("is-in-block");

          const left = document.createElement("div");
          left.className = "strava-run-left";

          const title = document.createElement("span");
          title.className = "strava-run-title";
          title.textContent = run.name;

          const meta = document.createElement("span");
          meta.className = "strava-run-meta";
          const paceStr = formatStravaPace(run.distanceKm, run.movingTimeSec);
          const durStr = formatDurationMins(run.movingTimeSec);
          const hrStr = run.avgHr ? ` • HR ${Math.round(run.avgHr)}` : "";
          const blockTag = inBlock ? " • In 7-Wk Plan" : "";
          meta.textContent = `${run.startDate} • ${paceStr} • ${durStr}${hrStr}${blockTag}`;

          left.appendChild(title);
          left.appendChild(meta);

          const right = document.createElement("div");
          right.className = "strava-run-right";

          const kmBadge = document.createElement("span");
          kmBadge.className = "strava-km-badge";
          kmBadge.textContent = `${run.distanceKm} km`;
          right.appendChild(kmBadge);

          if (/^\d+$/.test(run.activityId)) {
            const ext = document.createElement("a");
            ext.className = "strava-ext-link";
            ext.href = `https://www.strava.com/activities/${run.activityId}`;
            ext.target = "_blank";
            ext.rel = "noopener noreferrer";
            ext.textContent = "Strava ↗";
            right.appendChild(ext);
          }

          row.appendChild(left);
          row.appendChild(right);
          runsList.appendChild(row);
        });
      }
    }
  }

  function setupStravaHandlers() {
    const csvInput = document.getElementById("input-strava-csv");
    if (csvInput) {
      csvInput.addEventListener("change", (ev) => {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) {
          showToast("CSV file is too large (max 2 MB)");
          return;
        }
        const reader = new FileReader();
        reader.onload = async (loadEv) => {
          try {
            if (!csrfToken) await syncWithServer();
            const res = await window.fetch("/api/strava/import-csv", {
              method: "POST",
              credentials: "same-origin",
              headers: {
                "Content-Type": "application/json",
                "X-CSRF-Token": csrfToken
              },
              body: JSON.stringify({ csvText: String(loadEv.target.result) })
            });
            const payload = await res.json();
            if (!res.ok) {
              showToast(payload.error || "Could not parse Strava CSV");
              return;
            }
            if (Array.isArray(payload.activities)) {
              stravaState.activities = payload.activities;
            }
            renderAll();
            showToast(`Imported ${payload.importedCount || 0} Strava runs!`);
          } catch (_err) {
            showToast("Failed to upload Strava CSV");
          }
        };
        reader.readAsText(file);
        csvInput.value = "";
      });
    }

    const clearBtn = document.getElementById("btn-clear-strava");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => disconnectStrava(true));
    }

    // Handle OAuth callback query parameter cleanly
    const params = new URLSearchParams(window.location.search);
    const stravaStatus = params.get("strava");
    if (stravaStatus) {
      window.history.replaceState({}, document.title, window.location.pathname);
      switchPage("view-strava");
      if (stravaStatus === "connected") {
        showToast("Strava connected & runs synced!");
      } else if (stravaStatus === "denied") {
        showToast("Strava authorization was cancelled");
      } else if (stravaStatus === "not_configured") {
        showToast("Set STRAVA_CLIENT_ID & STRAVA_CLIENT_SECRET first");
      } else {
        showToast("Strava connection failed — please try again");
      }
    }
  }

  // =========================================================================
  // Google Health API (Fitbit / Pixel Watch) Status, Sync & Readiness
  // =========================================================================
  function getHealthMetricForDate(isoDate) {
    return (healthState.metrics || []).find((m) => m.date === isoDate) || null;
  }

  function formatSleepMin(mins) {
    if (mins == null || mins <= 0) return "--";
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}h ${String(m).padStart(2, "0")}m`;
  }

  function getAverageRhrBaseline() {
    const rhrs = (healthState.metrics || [])
      .filter((m) => typeof m.rhrBpm === "number")
      .slice(0, 7)
      .map((m) => m.rhrBpm);
    if (rhrs.length === 0) return null;
    const avg = rhrs.reduce((a, b) => a + b, 0) / rhrs.length;
    return Math.round(avg * 10) / 10;
  }

  function evaluateReadiness(metric, baselineRhr) {
    if (!metric) return { level: "neutral", label: "—", note: "" };
    const lowSleep = metric.sleepMin != null && metric.sleepMin < 390; // < 6h30m
    const highRhr =
      metric.rhrBpm != null && baselineRhr != null && metric.rhrBpm >= baselineRhr + 5;
    if (lowSleep || highRhr) {
      return {
        level: "caution",
        label: "Caution",
        note: lowSleep
          ? "Low sleep (<6.5h) — take extra walk breaks / cap Gym B at 2 sets"
          : "Elevated RHR (+5 bpm) — listen to your body & keep effort easy"
      };
    }
    if (metric.sleepMin != null && metric.sleepMin >= 450) {
      return {
        level: "good",
        label: "Ready",
        note: "Great recovery (7.5h+ sleep)"
      };
    }
    return { level: "neutral", label: "Steady", note: "Steady recovery" };
  }

  function formatDurationMin(sec) {
    if (!sec || sec <= 0) return "--";
    const totalMin = Math.round(sec / 60);
    if (totalMin < 60) return `${totalMin}m`;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }

  function formatWaterMl(ml) {
    if (ml == null || ml <= 0) return "--";
    return ml >= 1000 ? `${(ml / 1000).toFixed(2)} L` : `${Math.round(ml)} ml`;
  }

  async function fetchGoogleHealthStatus() {
    try {
      const res = await window.fetch("/api/google-health/status", {
        method: "GET",
        credentials: "same-origin"
      });
      if (!res.ok) return;
      const payload = await res.json();
      if (payload.csrfToken) csrfToken = payload.csrfToken;
      healthState.configured = Boolean(payload.configured);
      healthState.connected = Boolean(payload.connected);
      healthState.lastSyncedAt = Number(payload.lastSyncedAt) || 0;
      healthState.hasNutritionScope = Boolean(payload.hasNutritionScope);
      healthState.redirectUri = payload.redirectUri || "";
      if (Array.isArray(payload.metrics)) healthState.metrics = payload.metrics;
      if (Array.isArray(payload.exercises)) healthState.exercises = payload.exercises;
      if (Array.isArray(payload.nutritionLogs)) healthState.nutritionLogs = payload.nutritionLogs;
      renderAll();
    } catch (_err) {
      // Ignore offline errors
    }
  }

  function getLocalTodayIso() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function shiftIsoDate(isoStr, deltaDays) {
    const parts = (isoStr || getLocalTodayIso()).split("-").map(Number);
    const dt = new Date(Date.UTC(parts[0], (parts[1] || 1) - 1, (parts[2] || 1) + deltaDays));
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatReadableDate(isoStr) {
    if (!isoStr || isoStr.length !== 10) return isoStr || "";
    const parts = isoStr.split("-").map(Number);
    const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${days[dt.getUTCDay()]}, ${months[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
  }

  function getLatestSyncedHealthDate() {
    const metrics = healthState.metrics || [];
    const active = metrics.find(
      (m) =>
        m.sleepMin != null ||
        m.steps != null ||
        m.rhrBpm != null ||
        m.caloriesBurned != null ||
        m.foodKcal != null
    );
    return (active && active.date) || (metrics[0] && metrics[0].date) || getLocalTodayIso();
  }

  function ensureHealthFilterInitialized() {
    const anchor = getLatestSyncedHealthDate();
    if (!healthFilter.initialized) {
      healthFilter.selectedDate = anchor;
      healthFilter.endDate = anchor;
      healthFilter.startDate = shiftIsoDate(anchor, -6);
      if ((healthState.metrics || []).length > 0) {
        healthFilter.initialized = true;
      }
    }
    if (!healthFilter.selectedDate) healthFilter.selectedDate = anchor;
    if (!healthFilter.endDate) healthFilter.endDate = anchor;
    if (!healthFilter.startDate) healthFilter.startDate = shiftIsoDate(healthFilter.endDate, -6);
  }

  function applyHealthPreset(preset) {
    const anchor = getLatestSyncedHealthDate();
    healthFilter.preset = preset;
    healthFilter.initialized = true;
    if (preset === "day") {
      if (!healthFilter.selectedDate) healthFilter.selectedDate = anchor;
    } else if (preset === "7d") {
      healthFilter.endDate = anchor;
      healthFilter.startDate = shiftIsoDate(anchor, -6);
    } else if (preset === "14d") {
      healthFilter.endDate = anchor;
      healthFilter.startDate = shiftIsoDate(anchor, -13);
    } else if (preset === "30d") {
      healthFilter.endDate = anchor;
      healthFilter.startDate = shiftIsoDate(anchor, -29);
    } else if (preset === "block") {
      healthFilter.startDate = DATA.meta.startDate;
      healthFilter.endDate = DATA.meta.raceDate;
    } else if (preset === "custom") {
      if (!healthFilter.endDate) healthFilter.endDate = anchor;
      if (!healthFilter.startDate || healthFilter.startDate > healthFilter.endDate) {
        healthFilter.startDate = shiftIsoDate(healthFilter.endDate, -6);
      }
    }
    renderGoogleHealthView();
  }

  function getActiveHealthWindow() {
    ensureHealthFilterInitialized();
    const isSingleDay = healthFilter.preset === "day";
    const startDate = isSingleDay ? healthFilter.selectedDate : healthFilter.startDate;
    const endDate = isSingleDay ? healthFilter.selectedDate : healthFilter.endDate;
    const s = startDate <= endDate ? startDate : endDate;
    const e = startDate <= endDate ? endDate : startDate;
    const sParts = s.split("-").map(Number);
    const eParts = e.split("-").map(Number);
    const spanDays =
      Math.round(
        (Date.UTC(eParts[0], eParts[1] - 1, eParts[2]) -
          Date.UTC(sParts[0], sParts[1] - 1, sParts[2])) /
          86400000
      ) + 1;
    const summaryLabel = isSingleDay
      ? `${formatReadableDate(s)} (${s})`
      : `${formatReadableDate(s)} – ${formatReadableDate(e)} (${spanDays}d)`;
    return { isSingleDay, startDate: s, endDate: e, spanDays, summaryLabel };
  }

  function avgNonNull(rows, key) {
    const vals = rows.map((r) => r[key]).filter((v) => typeof v === "number" && Number.isFinite(v));
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  }

  function sumNonNull(rows, key) {
    const vals = rows.map((r) => r[key]).filter((v) => typeof v === "number" && Number.isFinite(v));
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0);
  }

  function minMaxNonNull(rows, key) {
    const vals = rows.map((r) => r[key]).filter((v) => typeof v === "number" && Number.isFinite(v));
    if (vals.length === 0) return null;
    return { min: Math.min(...vals), max: Math.max(...vals), count: vals.length };
  }

  async function triggerGoogleHealthSync(startDate, endDate) {
    try {
      const rangeMsg =
        startDate && endDate ? ` (${startDate} → ${endDate})` : "";
      showToast(`Syncing Fitbit / Google Health${rangeMsg}...`);
      if (!csrfToken) await syncWithServer();
      const bodyObj = {};
      if (startDate) bodyObj.startDate = startDate;
      if (endDate) bodyObj.endDate = endDate;
      const res = await window.fetch("/api/google-health/sync", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken
        },
        body: JSON.stringify(bodyObj)
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Google Health sync failed");
        return;
      }
      if (Array.isArray(data.metrics)) healthState.metrics = data.metrics;
      if (Array.isArray(data.exercises)) healthState.exercises = data.exercises;
      if (Array.isArray(data.nutritionLogs)) healthState.nutritionLogs = data.nutritionLogs;
      if (typeof data.hasNutritionScope === "boolean") {
        healthState.hasNutritionScope = data.hasNutritionScope;
      }
      if (data.lastSyncedAt) healthState.lastSyncedAt = data.lastSyncedAt;
      renderAll();
      const exCount = Array.isArray(data.exercises) ? data.exercises.length : 0;
      const warns = Array.isArray(data.warnings) ? data.warnings : [];
      if (warns.includes("nutrition_scope_needed")) {
        showToast(`Synced ${data.syncedDays || 0} days & ${exCount} workouts (add Nutrition scope for food/macros)`);
      } else {
        showToast(`Synced ${data.syncedDays || 0} days & ${exCount} workouts from Fitbit!`);
      }
    } catch (_err) {
      showToast("Could not reach server for Google Health sync");
    }
  }

  async function disconnectGoogleHealth(clearMetrics) {
    try {
      if (!csrfToken) await syncWithServer();
      const res = await window.fetch("/api/google-health/disconnect", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken
        },
        body: JSON.stringify({ clearMetrics: Boolean(clearMetrics) })
      });
      if (!res.ok) {
        showToast("Could not update Google Health connection");
        return;
      }
      const data = await res.json();
      healthState.connected = false;
      healthState.lastSyncedAt = 0;
      healthState.hasNutritionScope = false;
      if (Array.isArray(data.metrics)) healthState.metrics = data.metrics;
      if (Array.isArray(data.exercises)) healthState.exercises = data.exercises;
      if (Array.isArray(data.nutritionLogs)) healthState.nutritionLogs = data.nutritionLogs;
      renderAll();
      showToast(clearMetrics ? "Cleared synced Fitbit data" : "Disconnected Google Health");
    } catch (_err) {
      showToast("Network error updating Google Health");
    }
  }

  function getEffectiveSleepScore(m) {
    if (!m || m.sleepMin == null || m.sleepMin < 30) return null;
    if (typeof m.sleepScore === "number" && m.sleepScore >= 1 && m.sleepScore <= 100) {
      return Math.round(m.sleepScore);
    }
    const asleep = m.sleepMin;
    const durPts =
      asleep >= 480
        ? asleep <= 540
          ? 48
          : Math.max(40, 48 - (asleep - 540) * 0.04)
        : Math.max(8, 48 * Math.pow(asleep / 480, 1.15));
    const deep = m.sleepDeepMin || 0;
    const rem = m.sleepRemMin || 0;
    const stagePts =
      deep > 0 || rem > 0
        ? Math.max(4, Math.min(13.5, (deep / asleep / 0.18) * 13.5) + Math.min(13.5, (rem / asleep / 0.24) * 13.5))
        : 18;
    const awake = m.sleepAwakeMin || 0;
    const eff = asleep / Math.max(asleep, asleep + awake);
    const restPts = Math.min(1, Math.max(0, (eff - 0.7) / 0.27)) * 23;
    return Math.max(1, Math.min(99, Math.round(durPts + stagePts + restPts)));
  }

  function getSleepScoreTier(score) {
    if (score == null) return "Est. from stages & HR";
    if (score >= 90) return "Excellent (est.)";
    if (score >= 80) return "Good (est.)";
    if (score >= 60) return "Fair (est.)";
    return "Needs recovery (est.)";
  }

  function getCalorieDeficit(m) {
    if (!m || typeof m.caloriesBurned !== "number" || typeof m.foodKcal !== "number") return null;
    return Math.round(m.caloriesBurned - m.foodKcal);
  }

  function formatDeficitKcal(def) {
    if (def == null) return "--";
    const r = Math.round(def);
    if (r > 0) return `-${r.toLocaleString()} kcal`;
    if (r < 0) return `+${Math.abs(r).toLocaleString()} kcal`;
    return "0 kcal";
  }

  function renderGoogleHealthView() {
    const sideBadge = document.getElementById("sidebar-health-badge");
    const heading = document.getElementById("ghealth-status-heading");
    const pill = document.getElementById("ghealth-status-pill");
    const copy = document.getElementById("ghealth-status-copy");
    const oauthActions = document.getElementById("ghealth-oauth-actions");
    const nutritionBanner = document.getElementById("ghealth-nutrition-banner");
    const setupBox = document.getElementById("ghealth-setup-box");
    const redirectEl = document.getElementById("ghealth-redirect-uri");

    // Date & Range Filter Bar elements
    const filterSummaryEl = document.getElementById("ghealth-filter-summary");
    const dayControlsEl = document.getElementById("ghealth-day-controls");
    const rangeControlsEl = document.getElementById("ghealth-range-controls");
    const dayPickerEl = document.getElementById("ghealth-day-picker");
    const rangeStartEl = document.getElementById("ghealth-range-start");
    const rangeEndEl = document.getElementById("ghealth-range-end");
    const syncRangeBtn = document.getElementById("btn-ghealth-sync-range");

    // Dynamic Bento Labels
    const lblSleep = document.getElementById("ghealth-lbl-sleep");
    const lblSleepScore = document.getElementById("ghealth-lbl-sleep-score");
    const lblRhr = document.getElementById("ghealth-lbl-rhr");
    const lblHrv = document.getElementById("ghealth-lbl-hrv");
    const lblSteps = document.getElementById("ghealth-lbl-steps");
    const lblCals = document.getElementById("ghealth-lbl-cals");
    const lblAzm = document.getElementById("ghealth-lbl-azm");
    const lblKcal = document.getElementById("ghealth-lbl-kcal");
    const lblDeficit = document.getElementById("ghealth-lbl-deficit");
    const lblProt = document.getElementById("ghealth-lbl-prot");
    const lblCarbs = document.getElementById("ghealth-lbl-carbs");
    const lblFat = document.getElementById("ghealth-lbl-fat");
    const lblFiber = document.getElementById("ghealth-lbl-fiber");
    const lblWater = document.getElementById("ghealth-lbl-water");

    const lastSleepEl = document.getElementById("ghealth-last-sleep");
    const sleepSubEl = document.getElementById("ghealth-sleep-sub");
    const lastSleepScoreEl = document.getElementById("ghealth-last-sleep-score");
    const sleepScoreSubEl = document.getElementById("ghealth-sleep-score-sub");
    const lastRhrEl = document.getElementById("ghealth-last-rhr");
    const rhrSubEl = document.getElementById("ghealth-rhr-sub");
    const lastHrvEl = document.getElementById("ghealth-last-hrv");
    const hrvSubEl = document.getElementById("ghealth-hrv-sub");
    const lastVitalsEl = document.getElementById("ghealth-last-vitals");
    const vitalsSubEl = document.getElementById("ghealth-vitals-sub");

    const sleepCard = document.getElementById("ghealth-sleep-card");
    const sleepStageTitle = document.getElementById("ghealth-sleep-stage-title");
    const sleepStageDate = document.getElementById("ghealth-sleep-stage-date");
    const sleepStagesBar = document.getElementById("ghealth-sleep-stages-bar");
    const sleepStagesLegend = document.getElementById("ghealth-sleep-stages-legend");

    const lastWtEl = document.getElementById("ghealth-last-weight");
    const wtSubEl = document.getElementById("ghealth-weight-sub");
    const lastStepsEl = document.getElementById("ghealth-last-steps");
    const stepsSubEl = document.getElementById("ghealth-steps-sub");
    const lastCalsEl = document.getElementById("ghealth-last-cals");
    const calsSubEl = document.getElementById("ghealth-cals-sub");
    const lastAzmEl = document.getElementById("ghealth-last-azm");
    const azmSubEl = document.getElementById("ghealth-azm-sub");

    const nutrDateEl = document.getElementById("ghealth-nutr-date");
    const nutrKcalEl = document.getElementById("ghealth-nutr-kcal");
    const nutrKcalSubEl = document.getElementById("ghealth-nutr-kcal-sub");
    const deficitTile = document.getElementById("ghealth-tile-deficit");
    const nutrDeficitEl = document.getElementById("ghealth-nutr-deficit");
    const nutrBalanceEl = document.getElementById("ghealth-nutr-balance");
    const nutrProtEl = document.getElementById("ghealth-nutr-protein");
    const nutrProtSubEl = document.getElementById("ghealth-nutr-protein-sub");
    const nutrCarbsEl = document.getElementById("ghealth-nutr-carbs");
    const nutrCarbsSubEl = document.getElementById("ghealth-nutr-carbs-sub");
    const nutrFatEl = document.getElementById("ghealth-nutr-fat");
    const nutrFatSubEl = document.getElementById("ghealth-nutr-fat-sub");
    const nutrFiberEl = document.getElementById("ghealth-nutr-fiber");
    const nutrFiberSubEl = document.getElementById("ghealth-nutr-fiber-sub");
    const nutrWaterEl = document.getElementById("ghealth-nutr-water");
    const nutrWaterSubEl = document.getElementById("ghealth-nutr-water-sub");
    const protMeter = document.getElementById("ghealth-protein-meter");
    const protPctEl = document.getElementById("ghealth-protein-pct");
    const protFillEl = document.getElementById("ghealth-protein-fill");

    const exCountEl = document.getElementById("ghealth-exercises-count");
    const exListEl = document.getElementById("ghealth-exercises-list");

    const allMetrics = healthState.metrics || [];
    const allExercises = healthState.exercises || [];
    const baselineRhr = getAverageRhrBaseline();

    // Sync filter bar UI with active window
    const win = getActiveHealthWindow();
    document.querySelectorAll("#ghealth-preset-pills .health-preset-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-preset") === healthFilter.preset);
    });
    if (filterSummaryEl) filterSummaryEl.textContent = win.summaryLabel;
    if (dayControlsEl) dayControlsEl.classList.toggle("hidden", !win.isSingleDay);
    if (rangeControlsEl) rangeControlsEl.classList.toggle("hidden", win.isSingleDay);
    if (dayPickerEl && dayPickerEl.value !== healthFilter.selectedDate) {
      dayPickerEl.value = healthFilter.selectedDate;
    }
    if (rangeStartEl && rangeStartEl.value !== win.startDate) {
      rangeStartEl.value = win.startDate;
    }
    if (rangeEndEl && rangeEndEl.value !== win.endDate) {
      rangeEndEl.value = win.endDate;
    }
    if (syncRangeBtn) {
      syncRangeBtn.classList.toggle("hidden", !healthState.connected);
    }

    // Filter metrics & exercises to the selected date or range
    const filteredMetrics = allMetrics.filter(
      (m) => m.date >= win.startDate && m.date <= win.endDate
    );
    const filteredExercises = allExercises.filter(
      (ex) => ex.startDate >= win.startDate && ex.startDate <= win.endDate
    );
    const singleDayMetric = win.isSingleDay ? filteredMetrics[0] || null : null;

    if (sideBadge) {
      const show = healthState.connected || allMetrics.length > 0;
      sideBadge.classList.toggle("hidden", !show);
      sideBadge.textContent = healthState.connected ? "LIVE" : `${allMetrics.length}d`;
    }
    if (redirectEl && healthState.redirectUri) {
      redirectEl.textContent = healthState.redirectUri;
    }
    if (nutritionBanner) {
      const showUnlock = healthState.connected && !healthState.hasNutritionScope;
      nutritionBanner.classList.toggle("hidden", !showUnlock);
    }

    // Dynamic card titles (exact day vs rolled-up range)
    if (lblSleep) lblSleep.textContent = win.isSingleDay ? "SLEEP" : "AVG SLEEP";
    if (lblSleepScore) lblSleepScore.textContent = win.isSingleDay ? "SLEEP SCORE" : "AVG SLEEP SCORE";
    if (lblRhr) lblRhr.textContent = win.isSingleDay ? "RESTING HR" : "AVG RESTING HR";
    if (lblHrv) lblHrv.textContent = win.isSingleDay ? "HRV (RMSSD)" : "AVG HRV";
    if (lblSteps) lblSteps.textContent = win.isSingleDay ? "STEPS" : "AVG STEPS / DAY";
    if (lblCals) lblCals.textContent = win.isSingleDay ? "CALORIES BURNED" : "AVG BURNED / DAY";
    if (lblAzm) lblAzm.textContent = win.isSingleDay ? "ACTIVE ZONE MIN" : "TOTAL ACTIVE ZONE";
    if (lblKcal) lblKcal.textContent = win.isSingleDay ? "FOOD CALORIES" : "AVG FOOD KCAL";
    if (lblDeficit) lblDeficit.textContent = win.isSingleDay ? "CALORIE DEFICIT" : "AVG DEFICIT / DAY";
    if (lblProt) lblProt.textContent = win.isSingleDay ? "PROTEIN" : "AVG PROTEIN / DAY";
    if (lblCarbs) lblCarbs.textContent = win.isSingleDay ? "CARBS" : "AVG CARBS / DAY";
    if (lblFat) lblFat.textContent = win.isSingleDay ? "FAT" : "AVG FAT / DAY";
    if (lblFiber) lblFiber.textContent = win.isSingleDay ? "FIBER" : "AVG FIBER / DAY";
    if (lblWater) lblWater.textContent = win.isSingleDay ? "HYDRATION" : "AVG WATER / DAY";

    // Helper: latest reading on-or-before win.endDate for sparse metrics (Weight, Body Fat, VO2 Max)
    const upToEnd = allMetrics.filter((m) => m.date <= win.endDate);
    const latestWtInOrBefore = upToEnd.find((m) => m.weightKg != null) || allMetrics.find((m) => m.weightKg != null);
    const latestBfInOrBefore = upToEnd.find((m) => m.bodyFatPct != null) || allMetrics.find((m) => m.bodyFatPct != null);
    const latestVo2InOrBefore = upToEnd.find((m) => m.vo2Max != null) || allMetrics.find((m) => m.vo2Max != null);

    // =========================================================================
    // 1. RECOVERY & VITALS BENTO + SLEEP ARCHITECTURE
    // =========================================================================
    if (win.isSingleDay) {
      const m = singleDayMetric;
      const sc = getEffectiveSleepScore(m);
      if (lastSleepEl) lastSleepEl.textContent = m && m.sleepMin != null ? formatSleepMin(m.sleepMin) : "--";
      if (sleepSubEl) {
        sleepSubEl.textContent =
          m && m.sleepMin != null
            ? `${m.sleepMin >= 450 ? "Hit 7.5h+ goal!" : "Goal: 7.5+ hrs"} • ${m.date}`
            : `No sleep logged on ${win.startDate}`;
      }
      if (lastSleepScoreEl) lastSleepScoreEl.textContent = sc != null ? `${sc} / 100` : "--";
      if (sleepScoreSubEl) sleepScoreSubEl.textContent = getSleepScoreTier(sc);
      if (lastRhrEl) lastRhrEl.textContent = m && m.rhrBpm != null ? `${Math.round(m.rhrBpm)} bpm` : "--";
      if (rhrSubEl) {
        rhrSubEl.textContent = baselineRhr != null ? `7-day baseline: ${baselineRhr} bpm` : "Resting heart rate";
      }
      if (lastHrvEl) lastHrvEl.textContent = m && m.hrvMs != null ? `${Math.round(m.hrvMs)} ms` : "--";
      if (hrvSubEl) {
        const recentHrvs = allMetrics.filter((x) => x.hrvMs != null).slice(0, 7);
        const avg7 = avgNonNull(recentHrvs, "hrvMs");
        hrvSubEl.textContent = avg7 != null ? `7-day avg: ${Math.round(avg7 * 10) / 10} ms` : "Recovery index";
      }
      if (lastVitalsEl) {
        const vp = [];
        if (m && m.spo2Pct != null) vp.push(`${m.spo2Pct}%`);
        if (latestVo2InOrBefore) vp.push(`VO2 ${Math.round(latestVo2InOrBefore.vo2Max)}`);
        lastVitalsEl.textContent = vp.length > 0 ? vp.join(" • ") : "--";
      }
      if (vitalsSubEl) {
        const sp = [];
        if (m && m.respRate != null) sp.push(`Resp ${m.respRate} br/m`);
        if (latestVo2InOrBefore) sp.push(`VO2 ${latestVo2InOrBefore.date}`);
        vitalsSubEl.textContent = sp.length > 0 ? sp.join(" • ") : "SpO2, Resp & VO2 Max";
      }

      // Single-day Sleep Stages
      if (sleepCard && sleepStagesBar && sleepStagesLegend) {
        const hasStages = m && (m.sleepDeepMin || m.sleepRemMin || m.sleepLightMin);
        sleepCard.classList.toggle("hidden", !hasStages);
        if (hasStages) {
          const deep = m.sleepDeepMin || 0;
          const rem = m.sleepRemMin || 0;
          const light = m.sleepLightMin || 0;
          const awake = m.sleepAwakeMin || 0;
          const total = Math.max(1, deep + rem + light + awake);
          if (sleepStageTitle) sleepStageTitle.textContent = `Sleep Architecture (${formatSleepMin(m.sleepMin)} asleep)`;
          if (sleepStageDate) sleepStageDate.textContent = formatReadableDate(m.date);
          renderSleepStagesVisual(sleepStagesBar, sleepStagesLegend, deep, rem, light, awake, total, false);
        }
      }
    } else {
      // Date Range Rollup for Recovery & Vitals
      const avgSleep = avgNonNull(filteredMetrics, "sleepMin");
      const sleepNights = filteredMetrics.filter((m) => m.sleepMin != null).length;
      const hitGoalNights = filteredMetrics.filter((m) => m.sleepMin != null && m.sleepMin >= 450).length;
      const scores = filteredMetrics.map((m) => getEffectiveSleepScore(m)).filter((v) => v != null);
      const avgScore = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
      const avgRhr = avgNonNull(filteredMetrics, "rhrBpm");
      const rhrMM = minMaxNonNull(filteredMetrics, "rhrBpm");
      const avgHrv = avgNonNull(filteredMetrics, "hrvMs");
      const hrvMM = minMaxNonNull(filteredMetrics, "hrvMs");
      const avgSpo2 = avgNonNull(filteredMetrics, "spo2Pct");
      const avgResp = avgNonNull(filteredMetrics, "respRate");

      if (lastSleepEl) lastSleepEl.textContent = avgSleep != null ? formatSleepMin(Math.round(avgSleep)) : "--";
      if (sleepSubEl) {
        sleepSubEl.textContent =
          sleepNights > 0
            ? `${sleepNights} nights • ${hitGoalNights}/${sleepNights} hit 7.5h+`
            : "No sleep data in range";
      }
      if (lastSleepScoreEl) lastSleepScoreEl.textContent = avgScore != null ? `${avgScore} / 100` : "--";
      if (sleepScoreSubEl) {
        sleepScoreSubEl.textContent =
          scores.length > 0
            ? `Range: ${Math.min(...scores)}–${Math.max(...scores)} (${scores.length}n)`
            : "Est. from stages & HR";
      }
      if (lastRhrEl) lastRhrEl.textContent = avgRhr != null ? `${Math.round(avgRhr * 10) / 10} bpm` : "--";
      if (rhrSubEl) {
        rhrSubEl.textContent = rhrMM ? `Range: ${Math.round(rhrMM.min)}–${Math.round(rhrMM.max)} bpm (${rhrMM.count}d)` : "No RHR in range";
      }
      if (lastHrvEl) lastHrvEl.textContent = avgHrv != null ? `${Math.round(avgHrv * 10) / 10} ms` : "--";
      if (hrvSubEl) {
        hrvSubEl.textContent = hrvMM ? `Range: ${Math.round(hrvMM.min)}–${Math.round(hrvMM.max)} ms (${hrvMM.count}d)` : "No HRV in range";
      }
      if (lastVitalsEl) {
        const vp = [];
        if (avgSpo2 != null) vp.push(`${Math.round(avgSpo2 * 10) / 10}%`);
        if (latestVo2InOrBefore) vp.push(`VO2 ${Math.round(latestVo2InOrBefore.vo2Max)}`);
        lastVitalsEl.textContent = vp.length > 0 ? vp.join(" • ") : "--";
      }
      if (vitalsSubEl) {
        const sp = [];
        if (avgResp != null) sp.push(`Avg Resp ${Math.round(avgResp * 10) / 10} br/m`);
        if (latestVo2InOrBefore) sp.push(`VO2 ${latestVo2InOrBefore.date}`);
        vitalsSubEl.textContent = sp.length > 0 ? sp.join(" • ") : "SpO2, Resp & VO2 Max";
      }

      // Range-averaged Sleep Stages
      if (sleepCard && sleepStagesBar && sleepStagesLegend) {
        const stagedRows = filteredMetrics.filter((m) => m.sleepDeepMin || m.sleepRemMin || m.sleepLightMin);
        sleepCard.classList.toggle("hidden", stagedRows.length === 0);
        if (stagedRows.length > 0) {
          const avgDeep = Math.round(avgNonNull(stagedRows, "sleepDeepMin") || 0);
          const avgRem = Math.round(avgNonNull(stagedRows, "sleepRemMin") || 0);
          const avgLight = Math.round(avgNonNull(stagedRows, "sleepLightMin") || 0);
          const avgAwake = Math.round(avgNonNull(stagedRows, "sleepAwakeMin") || 0);
          const total = Math.max(1, avgDeep + avgRem + avgLight + avgAwake);
          if (sleepStageTitle) {
            sleepStageTitle.textContent = `Avg Sleep Architecture (${stagedRows.length} nights)`;
          }
          if (sleepStageDate) sleepStageDate.textContent = `${win.startDate} → ${win.endDate}`;
          renderSleepStagesVisual(sleepStagesBar, sleepStagesLegend, avgDeep, avgRem, avgLight, avgAwake, total, true);
        }
      }
    }

    // =========================================================================
    // 2. BODY COMPOSITION & DAILY ENERGY / ACTIVITY BENTO
    // =========================================================================
    if (lastWtEl) {
      if (latestWtInOrBefore && latestBfInOrBefore) {
        lastWtEl.textContent = `${latestWtInOrBefore.weightKg} kg • ${latestBfInOrBefore.bodyFatPct}%`;
      } else if (latestWtInOrBefore) {
        lastWtEl.textContent = `${latestWtInOrBefore.weightKg} kg`;
      } else {
        lastWtEl.textContent = "--";
      }
    }
    if (wtSubEl) {
      const rangeWts = filteredMetrics.filter((m) => m.weightKg != null);
      if (!win.isSingleDay && rangeWts.length >= 2) {
        const newest = rangeWts[0].weightKg;
        const oldest = rangeWts[rangeWts.length - 1].weightKg;
        const dRange = Math.round((newest - oldest) * 10) / 10;
        wtSubEl.textContent = `${dRange > 0 ? "+" : ""}${dRange} kg in range (${rangeWts.length} weigh-ins)`;
      } else if (latestWtInOrBefore) {
        const delta = Math.round((latestWtInOrBefore.weightKg - 90.0) * 10) / 10;
        wtSubEl.textContent = `${delta > 0 ? "+" : ""}${delta} kg vs 90 kg (${latestWtInOrBefore.date})`;
      } else {
        wtSubEl.textContent = "Goal: -2.5 to -3.5 kg";
      }
    }

    if (win.isSingleDay) {
      const m = singleDayMetric;
      if (lastStepsEl) lastStepsEl.textContent = m && m.steps != null ? m.steps.toLocaleString() : "--";
      if (stepsSubEl) {
        stepsSubEl.textContent =
          m && m.distanceKm != null ? `${m.distanceKm} km walked/run` : `Steps on ${win.startDate}`;
      }
      if (lastCalsEl) {
        lastCalsEl.textContent = m && m.caloriesBurned != null ? `${m.caloriesBurned.toLocaleString()} kcal` : "--";
      }
      if (calsSubEl) {
        calsSubEl.textContent = m && m.caloriesBurned != null ? `Total burn on ${m.date}` : "No burn data for date";
      }
      if (lastAzmEl) lastAzmEl.textContent = m && m.activeZoneMin != null ? `${m.activeZoneMin} AZM` : "--";
      if (azmSubEl) {
        const bits = [];
        if (m && m.activeMinModVig != null) bits.push(`${m.activeMinModVig} mod/vig min`);
        if (m && m.distanceKm != null) bits.push(`${m.distanceKm} km`);
        azmSubEl.textContent = bits.length > 0 ? bits.join(" • ") : "Active zones & distance";
      }
    } else {
      const avgSteps = avgNonNull(filteredMetrics, "steps");
      const totSteps = sumNonNull(filteredMetrics, "steps");
      const stepsDays = filteredMetrics.filter((m) => m.steps != null).length;
      const avgCals = avgNonNull(filteredMetrics, "caloriesBurned");
      const totCals = sumNonNull(filteredMetrics, "caloriesBurned");
      const calsDays = filteredMetrics.filter((m) => m.caloriesBurned != null).length;
      const totAzm = sumNonNull(filteredMetrics, "activeZoneMin");
      const avgAzm = avgNonNull(filteredMetrics, "activeZoneMin");
      const totDist = sumNonNull(filteredMetrics, "distanceKm");

      if (lastStepsEl) lastStepsEl.textContent = avgSteps != null ? Math.round(avgSteps).toLocaleString() : "--";
      if (stepsSubEl) {
        stepsSubEl.textContent =
          totSteps != null ? `Total: ${Math.round(totSteps).toLocaleString()} (${stepsDays}d)` : "No steps in range";
      }
      if (lastCalsEl) {
        lastCalsEl.textContent = avgCals != null ? `${Math.round(avgCals).toLocaleString()} kcal` : "--";
      }
      if (calsSubEl) {
        calsSubEl.textContent =
          totCals != null ? `Total: ${Math.round(totCals).toLocaleString()} kcal (${calsDays}d)` : "No burn data in range";
      }
      if (lastAzmEl) lastAzmEl.textContent = totAzm != null ? `${Math.round(totAzm)} AZM` : "--";
      if (azmSubEl) {
        const bits = [];
        if (avgAzm != null) bits.push(`Avg ${Math.round(avgAzm)}/d`);
        if (totDist != null) bits.push(`${Math.round(totDist * 10) / 10} km total`);
        azmSubEl.textContent = bits.length > 0 ? bits.join(" • ") : "No zone data in range";
      }
    }

    // =========================================================================
    // 3. NUTRITION, MACROS, FIBER, CALORIE DEFICIT & HYDRATION
    // =========================================================================
    const nutrDays = filteredMetrics.filter(
      (m) => m.foodKcal != null || m.proteinG != null || m.carbsG != null || m.fatG != null || m.fiberG != null || m.waterMl != null
    );
    const dispFoodKcal = win.isSingleDay
      ? singleDayMetric && singleDayMetric.foodKcal
      : avgNonNull(filteredMetrics, "foodKcal");
    const dispProt = win.isSingleDay
      ? singleDayMetric && singleDayMetric.proteinG
      : avgNonNull(filteredMetrics, "proteinG");
    const dispCarbs = win.isSingleDay
      ? singleDayMetric && singleDayMetric.carbsG
      : avgNonNull(filteredMetrics, "carbsG");
    const dispFat = win.isSingleDay
      ? singleDayMetric && singleDayMetric.fatG
      : avgNonNull(filteredMetrics, "fatG");
    const dispFiber = win.isSingleDay
      ? singleDayMetric && singleDayMetric.fiberG
      : avgNonNull(filteredMetrics, "fiberG");
    const dispWater = win.isSingleDay
      ? singleDayMetric && singleDayMetric.waterMl
      : avgNonNull(filteredMetrics, "waterMl");

    // Calorie Deficit = Calories Burned - Food Calories (positive = deficit, negative = surplus)
    const pairedDeficitDays = filteredMetrics
      .map((m) => ({ date: m.date, burned: m.caloriesBurned, food: m.foodKcal, deficit: getCalorieDeficit(m) }))
      .filter((x) => x.deficit != null);
    const dispDeficit = win.isSingleDay
      ? getCalorieDeficit(singleDayMetric)
      : pairedDeficitDays.length > 0
      ? pairedDeficitDays.reduce((s, x) => s + x.deficit, 0) / pairedDeficitDays.length
      : null;
    const totalDeficit =
      pairedDeficitDays.length > 0
        ? pairedDeficitDays.reduce((s, x) => s + x.deficit, 0)
        : null;

    if (nutrDateEl) {
      if (nutrDays.length > 0) {
        nutrDateEl.textContent = win.isSingleDay
          ? formatReadableDate(win.startDate)
          : `${nutrDays.length} day${nutrDays.length === 1 ? "" : "s"} logged in range`;
      } else if (healthState.connected && !healthState.hasNutritionScope) {
        nutrDateEl.textContent = "Add Nutrition scope to sync";
      } else {
        nutrDateEl.textContent = win.isSingleDay
          ? `No food logs on ${win.startDate}`
          : "No food logs in selected range";
      }
    }
    if (nutrKcalEl) {
      nutrKcalEl.textContent = dispFoodKcal != null ? `${Math.round(dispFoodKcal).toLocaleString()} kcal` : "--";
    }
    if (nutrKcalSubEl) {
      if (win.isSingleDay && singleDayMetric && singleDayMetric.caloriesBurned != null) {
        nutrKcalSubEl.textContent = `Burned: ${singleDayMetric.caloriesBurned.toLocaleString()} kcal`;
      } else if (!win.isSingleDay && nutrDays.length > 0) {
        const totFood = sumNonNull(filteredMetrics, "foodKcal");
        nutrKcalSubEl.textContent = totFood != null ? `Total: ${Math.round(totFood).toLocaleString()} kcal` : "Total intake";
      } else {
        nutrKcalSubEl.textContent = "Total intake";
      }
    }
    if (deficitTile) {
      deficitTile.classList.remove("macro-tile-deficit", "macro-tile-surplus");
      if (dispDeficit != null) {
        deficitTile.classList.add(dispDeficit >= 0 ? "macro-tile-deficit" : "macro-tile-surplus");
      }
    }
    if (nutrDeficitEl) {
      nutrDeficitEl.textContent = dispDeficit != null ? formatDeficitKcal(dispDeficit) : "--";
    }
    if (nutrBalanceEl) {
      if (dispDeficit != null) {
        if (win.isSingleDay) {
          nutrBalanceEl.textContent =
            dispDeficit > 0
              ? `Deficit • Goal: 300–400 kcal`
              : dispDeficit < 0
              ? `Surplus vs burned`
              : "Maintenance balance";
        } else {
          const totLabel =
            totalDeficit != null
              ? `Total: ${formatDeficitKcal(totalDeficit)} (${pairedDeficitDays.length}d)`
              : "";
          nutrBalanceEl.textContent = `${dispDeficit >= 0 ? "Deficit" : "Surplus"} • ${totLabel}`;
        }
      } else {
        nutrBalanceEl.textContent = "Needs both burn & food logs";
      }
    }
    if (nutrProtEl) nutrProtEl.textContent = dispProt != null ? `${Math.round(dispProt)}g` : "--";
    if (nutrProtSubEl) {
      if (dispProt != null) {
        nutrProtSubEl.textContent =
          dispProt >= 160 ? "Hit 160–180g target!" : `${Math.round(160 - dispProt)}g below 160g floor`;
      } else {
        nutrProtSubEl.textContent = "Target: 160–180g / day";
      }
    }
    if (nutrCarbsEl) nutrCarbsEl.textContent = dispCarbs != null ? `${Math.round(dispCarbs)}g` : "--";
    if (nutrCarbsSubEl) {
      nutrCarbsSubEl.textContent = win.isSingleDay ? "Daily fuel" : "Daily avg fuel";
    }
    if (nutrFatEl) nutrFatEl.textContent = dispFat != null ? `${Math.round(dispFat)}g` : "--";
    if (nutrFatSubEl) nutrFatSubEl.textContent = "Daily dietary fat";
    if (nutrFiberEl) nutrFiberEl.textContent = dispFiber != null ? `${Math.round(dispFiber * 10) / 10}g` : "--";
    if (nutrFiberSubEl) {
      if (dispFiber != null) {
        nutrFiberSubEl.textContent =
          dispFiber >= 25 ? "Hit 25–35g target!" : `${Math.round(25 - dispFiber)}g to 25g floor`;
      } else {
        nutrFiberSubEl.textContent = "Target: 25–35g / day";
      }
    }
    if (nutrWaterEl) nutrWaterEl.textContent = dispWater != null ? formatWaterMl(dispWater) : "--";
    if (nutrWaterSubEl) {
      nutrWaterSubEl.textContent =
        dispWater != null ? `${Math.round(dispWater)} ml${win.isSingleDay ? "" : "/day avg"}` : "Hydration log";
    }
    if (protMeter && protPctEl && protFillEl) {
      const hasProt = dispProt != null;
      protMeter.classList.toggle("hidden", !hasProt);
      if (hasProt) {
        const pct = Math.min(100, Math.round((dispProt / 170) * 100));
        protPctEl.textContent = `${Math.round(dispProt)}g / 170g (${pct}%)`;
        protFillEl.style.width = `${pct}%`;
      }
    }

    // =========================================================================
    // 4. SYNCED FITBIT EXERCISES / WORKOUTS FEED (Filtered to Selected Window)
    // =========================================================================
    if (exCountEl) {
      exCountEl.textContent = `${filteredExercises.length} workout${filteredExercises.length === 1 ? "" : "s"}`;
    }
    if (exListEl) {
      exListEl.replaceChildren();
      if (filteredExercises.length === 0) {
        const empty = document.createElement("p");
        empty.className = "strava-empty";
        empty.textContent = win.isSingleDay
          ? `No Fitbit workouts recorded on ${win.startDate}. Switch to 7D Rollup or pick another date above.`
          : `No Fitbit workouts recorded between ${win.startDate} and ${win.endDate}.`;
        exListEl.appendChild(empty);
      } else {
        filteredExercises.slice(0, 30).forEach((ex) => {
          const row = document.createElement("div");
          const etUpper = (ex.exerciseType || "").toUpperCase();
          row.className = "strava-run-row fitbit-ex-row";
          if (etUpper.includes("WEIGHT") || etUpper.includes("STRENGTH") || etUpper.includes("GYM")) {
            row.classList.add("is-gym");
          } else if (etUpper.includes("RUN") || etUpper.includes("TREADMILL")) {
            row.classList.add("is-run");
          }

          const left = document.createElement("div");
          left.className = "strava-run-left";

          const title = document.createElement("span");
          title.className = "strava-run-title";
          title.textContent = ex.name;

          const meta = document.createElement("span");
          meta.className = "strava-run-meta";
          const eBits = [ex.startDate, formatDurationMin(ex.durationSec)];
          if (ex.distanceKm != null) eBits.push(`${ex.distanceKm} km`);
          if (ex.avgHr != null) eBits.push(`Avg HR ${Math.round(ex.avgHr)}`);
          if (ex.activeZoneMin != null) eBits.push(`${ex.activeZoneMin} AZM`);
          if (ex.steps != null && ex.steps > 0) eBits.push(`${ex.steps.toLocaleString()} steps`);
          meta.textContent = eBits.join(" • ");

          left.appendChild(title);
          left.appendChild(meta);

          const right = document.createElement("div");
          right.className = "strava-run-right";
          const badge = document.createElement("span");
          badge.className = "fitbit-badge";
          badge.textContent = ex.calories != null ? `${ex.calories} kcal` : formatDurationMin(ex.durationSec);
          right.appendChild(badge);

          row.appendChild(left);
          row.appendChild(right);
          exListEl.appendChild(row);
        });
      }
    }

    // =========================================================================
    // 5. OAUTH CONNECTION HEADER CONTROLS
    // =========================================================================
    if (oauthActions) oauthActions.replaceChildren();

    if (healthState.connected) {
      if (heading) heading.textContent = "Fitbit / Google Health Connected";
      if (pill) {
        pill.textContent = "Connected";
        pill.className = "strava-pill is-health-connected";
      }
      if (copy) {
        const lastTxt = healthState.lastSyncedAt
          ? `Last synced ${new Date(healthState.lastSyncedAt).toLocaleString()}.`
          : "Connected and ready to sync.";
        copy.textContent = `${lastTxt} Use the date & range filter below to inspect any specific day or rolled-up multi-day averages.`;
      }
      if (setupBox) setupBox.classList.add("hidden");

      if (oauthActions) {
        const syncBtn = document.createElement("button");
        syncBtn.type = "button";
        syncBtn.className = "pill-btn pill-btn-health";
        syncBtn.textContent = "↻ Sync Fitbit Now";
        syncBtn.addEventListener("click", () => triggerGoogleHealthSync());

        const discBtn = document.createElement("button");
        discBtn.type = "button";
        discBtn.className = "pill-btn";
        discBtn.textContent = "Disconnect";
        discBtn.addEventListener("click", () => disconnectGoogleHealth(false));

        oauthActions.appendChild(syncBtn);
        oauthActions.appendChild(discBtn);
        if (allMetrics.length > 0 || allExercises.length > 0) {
          const clearDataBtn = document.createElement("button");
          clearDataBtn.type = "button";
          clearDataBtn.className = "pill-btn";
          clearDataBtn.textContent = "Clear Data";
          clearDataBtn.addEventListener("click", () => disconnectGoogleHealth(true));
          oauthActions.appendChild(clearDataBtn);
        }
      }
    } else if (healthState.configured) {
      if (heading) heading.textContent = "Ready to Connect Fitbit / Google Health";
      if (pill) {
        pill.textContent = "Ready";
        pill.className = "strava-pill";
      }
      if (copy) {
        copy.textContent =
          "Google Health API credentials are loaded on the server. Click below and pick your personal Gmail (Fitbit account) to authorize read-only access.";
      }
      if (setupBox) setupBox.classList.add("hidden");

      if (oauthActions) {
        const connectLink = document.createElement("a");
        connectLink.className = "pill-btn pill-btn-health";
        connectLink.href = "/api/google-health/connect";
        connectLink.textContent = "Connect Fitbit / Google Health ↗";
        oauthActions.appendChild(connectLink);
      }
    } else {
      if (heading) heading.textContent = "Google Health Credentials Not Found";
      if (pill) {
        pill.textContent = "Setup Needed";
        pill.className = "strava-pill";
      }
      if (copy) {
        copy.textContent =
          "Add GOOGLE_HEALTH_CLIENT_ID and GOOGLE_HEALTH_CLIENT_SECRET to Secret Manager (Cloud Run) or local env.py to enable one-click Fitbit sync.";
      }
      if (setupBox) setupBox.classList.remove("hidden");
    }

    // Update interactive metric chart panel (if open) + active tile ring
    renderHealthMetricChart(win, allMetrics);
  }

  function getHealthChartConfig(metricKey) {
    const map = {
      sleep: {
        key: "sleepMin",
        title: "Sleep Duration",
        defaultType: "bar",
        color: "var(--aqua)",
        goal: 450,
        goalLabel: "7.5h goal",
        additive: false,
        tightY: false,
        formatVal: (v) => formatSleepMin(Math.round(v)),
        formatAxis: (v) => `${(v / 60).toFixed(1)}h`
      },
      sleepScore: {
        key: "sleepScore",
        getValue: (m) => getEffectiveSleepScore(m),
        title: "Sleep Score (Estimated)",
        defaultType: "line",
        color: "var(--aqua)",
        goal: 85,
        goalLabel: "85 Good",
        additive: false,
        tightY: true,
        formatVal: (v) => `${Math.round(v)} / 100`,
        formatAxis: (v) => `${Math.round(v)}`
      },
      rhr: {
        key: "rhrBpm",
        title: "Resting Heart Rate",
        defaultType: "line",
        color: "var(--tangerine)",
        additive: false,
        tightY: true,
        formatVal: (v) => `${Math.round(v * 10) / 10} bpm`,
        formatAxis: (v) => `${Math.round(v)}`
      },
      hrv: {
        key: "hrvMs",
        title: "Heart Rate Variability (HRV)",
        defaultType: "line",
        color: "var(--violet)",
        additive: false,
        tightY: true,
        formatVal: (v) => `${Math.round(v * 10) / 10} ms`,
        formatAxis: (v) => `${Math.round(v)}`
      },
      spo2: {
        key: "spo2Pct",
        title: "Blood Oxygen (SpO2)",
        defaultType: "line",
        color: "var(--cobalt)",
        additive: false,
        tightY: true,
        formatVal: (v) => `${Math.round(v * 10) / 10}%`,
        formatAxis: (v) => `${Math.round(v)}%`
      },
      weight: {
        key: "weightKg",
        title: "Body Weight",
        defaultType: "line",
        color: "var(--volt)",
        additive: false,
        tightY: true,
        fallbackAllHistory: true,
        formatVal: (v) => `${Math.round(v * 100) / 100} kg`,
        formatAxis: (v) => `${v.toFixed(1)}`
      },
      steps: {
        key: "steps",
        title: "Daily Steps",
        defaultType: "bar",
        color: "var(--aqua)",
        goal: 10000,
        goalLabel: "10k",
        additive: true,
        tightY: false,
        formatVal: (v) => `${Math.round(v).toLocaleString()} steps`,
        formatAxis: (v) => (v >= 1000 ? `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `${Math.round(v)}`)
      },
      cals: {
        key: "caloriesBurned",
        title: "Calories Burned",
        defaultType: "bar",
        color: "var(--tangerine)",
        additive: true,
        tightY: false,
        formatVal: (v) => `${Math.round(v).toLocaleString()} kcal`,
        formatAxis: (v) => `${Math.round(v).toLocaleString()}`
      },
      azm: {
        key: "activeZoneMin",
        title: "Active Zone Minutes",
        defaultType: "bar",
        color: "var(--volt)",
        additive: true,
        tightY: false,
        formatVal: (v) => `${Math.round(v)} AZM`,
        formatAxis: (v) => `${Math.round(v)}`
      },
      foodKcal: {
        key: "foodKcal",
        title: "Food Calories",
        defaultType: "bar",
        color: "var(--cobalt)",
        additive: true,
        tightY: false,
        formatVal: (v) => `${Math.round(v).toLocaleString()} kcal`,
        formatAxis: (v) => `${Math.round(v).toLocaleString()}`
      },
      deficit: {
        key: "deficit",
        getValue: (m) => getCalorieDeficit(m),
        title: "Calorie Deficit (Burned − Food)",
        defaultType: "bar",
        color: "var(--aqua)",
        negColor: "var(--tangerine)",
        goal: 350,
        goalLabel: "350 kcal goal",
        additive: true,
        tightY: false,
        allowNegative: true,
        formatVal: (v) => formatDeficitKcal(v),
        formatAxis: (v) => `${Math.round(v)}`
      },
      protein: {
        key: "proteinG",
        title: "Daily Protein",
        defaultType: "bar",
        color: "var(--volt)",
        goal: 170,
        goalLabel: "170g goal",
        additive: true,
        tightY: false,
        formatVal: (v) => `${Math.round(v * 10) / 10}g`,
        formatAxis: (v) => `${Math.round(v)}g`
      },
      carbs: {
        key: "carbsG",
        title: "Daily Carbs",
        defaultType: "bar",
        color: "var(--cobalt)",
        additive: true,
        tightY: false,
        formatVal: (v) => `${Math.round(v * 10) / 10}g`,
        formatAxis: (v) => `${Math.round(v)}g`
      },
      fat: {
        key: "fatG",
        title: "Daily Fat",
        defaultType: "bar",
        color: "var(--violet)",
        additive: true,
        tightY: false,
        formatVal: (v) => `${Math.round(v * 10) / 10}g`,
        formatAxis: (v) => `${Math.round(v)}g`
      },
      fiber: {
        key: "fiberG",
        title: "Dietary Fiber",
        defaultType: "bar",
        color: "var(--aqua)",
        goal: 30,
        goalLabel: "30g goal",
        additive: true,
        tightY: false,
        formatVal: (v) => `${Math.round(v * 10) / 10}g`,
        formatAxis: (v) => `${Math.round(v)}g`
      },
      water: {
        key: "waterMl",
        title: "Daily Hydration",
        defaultType: "bar",
        color: "var(--aqua)",
        goal: 3000,
        goalLabel: "3.0L",
        additive: true,
        tightY: false,
        formatVal: (v) => formatWaterMl(v),
        formatAxis: (v) => `${(v / 1000).toFixed(1)}L`
      }
    };
    return map[metricKey] || null;
  }

  function formatShortAxisDate(isoStr) {
    if (!isoStr || isoStr.length !== 10) return isoStr || "";
    const parts = isoStr.split("-").map(Number);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${months[parts[1] - 1]} ${parts[2]}`;
  }

  function renderHealthMetricChart(win, allMetrics) {
    const card = document.getElementById("ghealth-chart-card");
    const kickerEl = document.getElementById("ghealth-chart-kicker");
    const titleEl = document.getElementById("ghealth-chart-title");
    const statsEl = document.getElementById("ghealth-chart-stats");
    const hoverEl = document.getElementById("ghealth-chart-hover");
    const canvasEl = document.getElementById("ghealth-chart-canvas");

    // Highlight whichever metric tile is currently active
    document.querySelectorAll(".health-metric-clickable").forEach((tile) => {
      tile.classList.toggle(
        "is-chart-active",
        tile.getAttribute("data-metric") === healthChartState.activeMetric
      );
    });

    if (!card || !canvasEl) return;
    const cfg = getHealthChartConfig(healthChartState.activeMetric);
    if (!cfg) {
      card.classList.add("hidden");
      return;
    }
    card.classList.remove("hidden");

    // Sync Bars / Line active toggle
    document.querySelectorAll(".health-chart-type-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-chart-type") === healthChartState.chartType);
    });

    // Determine effective chart date window:
    // - In Range mode: exact selected date range
    // - In Single Day mode: 14-day trend ending on the selected date (with selected day highlighted!)
    let chartStart = win.startDate;
    let chartEnd = win.endDate;
    let windowNote = `${formatShortAxisDate(chartStart)} – ${formatShortAxisDate(chartEnd)}`;
    if (win.isSingleDay) {
      chartStart = shiftIsoDate(win.endDate, -13);
      chartEnd = win.endDate;
      windowNote = `14-day trend ending ${formatShortAxisDate(chartEnd)} • Selected day highlighted`;
    }

    const readMetricVal = (m) => {
      const v = typeof cfg.getValue === "function" ? cfg.getValue(m) : m[cfg.key];
      return typeof v === "number" && Number.isFinite(v) ? v : null;
    };

    let series = allMetrics
      .filter((m) => m.date >= chartStart && m.date <= chartEnd)
      .map((m) => ({ date: m.date, value: readMetricVal(m) }))
      .filter((p) => p.value !== null)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

    // For sparse metrics like Weight, fall back to all logged history if <2 points in selected window
    if (cfg.fallbackAllHistory && series.length < 2) {
      const allPts = allMetrics
        .map((m) => ({ date: m.date, value: readMetricVal(m) }))
        .filter((p) => p.value !== null)
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      if (allPts.length > series.length) {
        series = allPts;
        windowNote = `All ${allPts.length} logged weigh-in${allPts.length === 1 ? "" : "s"}`;
      }
    }

    if (kickerEl) kickerEl.textContent = windowNote.toUpperCase();
    if (titleEl) titleEl.textContent = cfg.title;

    if (statsEl) statsEl.replaceChildren();
    canvasEl.replaceChildren();

    if (series.length === 0) {
      if (hoverEl) hoverEl.textContent = "No data in window";
      const empty = document.createElement("p");
      empty.className = "strava-empty";
      empty.style.padding = "18px 10px";
      empty.style.textAlign = "center";
      empty.textContent = `No ${cfg.title.toLowerCase()} readings found for this window. Pick a wider range or click "↻ Fetch Range".`;
      canvasEl.appendChild(empty);
      return;
    }

    const vals = series.map((p) => p.value);
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    const sumVal = vals.reduce((a, b) => a + b, 0);
    const avgVal = sumVal / vals.length;

    const addStatChip = (label, valText) => {
      if (!statsEl) return;
      const chip = document.createElement("span");
      chip.className = "health-chart-stat-chip";
      chip.appendChild(document.createTextNode(`${label}: `));
      const strong = document.createElement("strong");
      strong.textContent = valText;
      chip.appendChild(strong);
      statsEl.appendChild(chip);
    };

    addStatChip("Avg", cfg.formatVal(avgVal));
    addStatChip("Min", cfg.formatVal(minVal));
    addStatChip("Max", cfg.formatVal(maxVal));
    if (cfg.additive && series.length > 1) {
      addStatChip("Total", cfg.formatVal(sumVal));
    } else if (series.length > 1) {
      const diff = Math.round((series[series.length - 1].value - series[0].value) * 10) / 10;
      addStatChip("Δ", `${diff > 0 ? "+" : ""}${diff}`);
    }

    const latestPt = series[series.length - 1];
    const defaultHoverPt =
      (win.isSingleDay && series.find((p) => p.date === win.startDate)) || latestPt;
    const setHoverReadout = (pt) => {
      if (!hoverEl || !pt) return;
      hoverEl.textContent = `${formatReadableDate(pt.date)}: ${cfg.formatVal(pt.value)}`;
    };
    setHoverReadout(defaultHoverPt);

    // Pure SVG Chart Rendering (strict createElementNS DOM construction)
    const SVG_NS = "http://www.w3.org/2000/svg";
    const svgEl = (tag, attrs) => {
      const el = document.createElementNS(SVG_NS, tag);
      if (attrs) {
        Object.keys(attrs).forEach((k) => el.setAttribute(k, String(attrs[k])));
      }
      return el;
    };

    const W = 680;
    const H = 215;
    const padL = 50;
    const padR = 18;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const refVal = typeof cfg.goal === "number" ? cfg.goal : avgVal;
    const refText = typeof cfg.goal === "number" ? cfg.goalLabel : "Avg";

    let yMin = 0;
    let yMax = Math.max(maxVal, refVal || 0) * 1.12;
    if (cfg.allowNegative) {
      yMin = Math.min(0, minVal * 1.15);
      yMax = Math.max(0, maxVal, refVal || 0) * 1.15;
    } else if (cfg.tightY && healthChartState.chartType === "line") {
      const span = Math.max(maxVal - minVal, 2);
      yMin = Math.max(0, minVal - span * 0.25);
      yMax = maxVal + span * 0.25;
    } else if (cfg.tightY) {
      const span = Math.max(maxVal - minVal, 2);
      yMin = Math.max(0, minVal - span * 0.4);
      yMax = maxVal + span * 0.15;
    }
    if (yMax <= yMin) yMax = yMin + 10;

    const yFor = (v) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
    const zeroY = yFor(0);

    const svg = svgEl("svg", {
      class: "health-svg-chart",
      viewBox: `0 0 ${W} ${H}`,
      role: "img",
      "aria-label": `${cfg.title} chart`
    });

    // Horizontal grid lines + Y-axis labels (4 ticks)
    const tickCount = 3;
    for (let i = 0; i <= tickCount; i += 1) {
      const frac = i / tickCount;
      const tickVal = yMin + (yMax - yMin) * frac;
      const y = yFor(tickVal);
      svg.appendChild(svgEl("line", { x1: padL, y1: y, x2: W - padR, y2: y, class: "hc-grid-line" }));
      const lbl = svgEl("text", {
        x: padL - 7,
        y: y + 3.5,
        "text-anchor": "end",
        class: "hc-axis-label"
      });
      lbl.textContent = cfg.formatAxis(tickVal);
      svg.appendChild(lbl);
    }

    // Zero baseline for signed metrics (e.g. Calorie Deficit / Surplus)
    if (cfg.allowNegative && yMin < 0 && yMax > 0) {
      svg.appendChild(
        svgEl("line", {
          x1: padL,
          y1: zeroY,
          x2: W - padR,
          y2: zeroY,
          stroke: "var(--ink-muted)",
          "stroke-width": "1.2",
          opacity: "0.7"
        })
      );
    }

    // Dashed Goal / Average Reference Line
    if (refVal != null && refVal >= yMin && refVal <= yMax) {
      const ry = yFor(refVal);
      svg.appendChild(svgEl("line", { x1: padL, y1: ry, x2: W - padR, y2: ry, class: "hc-ref-line" }));
      const rLbl = svgEl("text", {
        x: W - padR,
        y: Math.max(padT + 10, ry - 4),
        "text-anchor": "end",
        class: "hc-ref-label"
      });
      rLbl.textContent = refText;
      svg.appendChild(rLbl);
    }

    const n = series.length;
    const slotW = plotW / Math.max(n, 1);
    const xCenter = (idx) => (n === 1 ? padL + plotW / 2 : padL + slotW * idx + slotW / 2);

    if (healthChartState.chartType === "bar") {
      const barW = Math.max(8, Math.min(34, slotW * 0.62));
      const baseLineY = cfg.allowNegative ? zeroY : padT + plotH;
      series.forEach((pt, idx) => {
        const cx = xCenter(idx);
        const yVal = yFor(pt.value);
        const yTop = Math.min(yVal, baseLineY);
        const barH = Math.max(3, Math.abs(baseLineY - yVal));
        const isSelected = win.isSingleDay && pt.date === win.startDate;
        const barColor =
          isSelected
            ? "var(--volt)"
            : pt.value < 0 && cfg.negColor
            ? cfg.negColor
            : cfg.color;
        const rect = svgEl("rect", {
          x: cx - barW / 2,
          y: yTop,
          width: barW,
          height: barH,
          rx: Math.min(6, barW / 3),
          fill: barColor,
          opacity: isSelected ? "1" : "0.86",
          class: isSelected ? "hc-bar hc-bar-selected" : "hc-bar",
          tabindex: "0"
        });
        const tip = svgEl("title");
        tip.textContent = `${formatReadableDate(pt.date)}: ${cfg.formatVal(pt.value)}`;
        rect.appendChild(tip);

        rect.addEventListener("mouseenter", () => setHoverReadout(pt));
        rect.addEventListener("focus", () => setHoverReadout(pt));
        rect.addEventListener("click", () => {
          setHoverReadout(pt);
          healthFilter.preset = "day";
          healthFilter.selectedDate = pt.date;
          healthFilter.initialized = true;
          renderGoogleHealthView();
        });
        svg.appendChild(rect);
      });
    } else {
      // Smooth Line + Soft Area Fill + Interactive Dots
      const coords = series.map((pt, idx) => ({ x: xCenter(idx), y: yFor(pt.value), pt }));
      if (coords.length >= 2) {
        const lineD = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
        const baseY = (padT + plotH).toFixed(1);
        const areaD = `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY} L ${coords[0].x.toFixed(1)} ${baseY} Z`;
        svg.appendChild(svgEl("path", { d: areaD, fill: cfg.color, class: "hc-area-path" }));
        svg.appendChild(svgEl("path", { d: lineD, stroke: cfg.color, class: "hc-line-path" }));
      }
      coords.forEach(({ x, y, pt }) => {
        const isSelected = win.isSingleDay && pt.date === win.startDate;
        const dot = svgEl("circle", {
          cx: x.toFixed(1),
          cy: y.toFixed(1),
          r: isSelected ? "6.5" : n > 18 ? "4" : "5",
          fill: isSelected ? "var(--volt)" : cfg.color,
          class: "hc-point-dot",
          tabindex: "0"
        });
        const tip = svgEl("title");
        tip.textContent = `${formatReadableDate(pt.date)}: ${cfg.formatVal(pt.value)}`;
        dot.appendChild(tip);

        dot.addEventListener("mouseenter", () => setHoverReadout(pt));
        dot.addEventListener("focus", () => setHoverReadout(pt));
        dot.addEventListener("click", () => {
          setHoverReadout(pt);
          healthFilter.preset = "day";
          healthFilter.selectedDate = pt.date;
          healthFilter.initialized = true;
          renderGoogleHealthView();
        });
        svg.appendChild(dot);
      });
    }

    // X-axis date labels (auto-thinned to max ~8 labels so they stay crisp)
    const maxLabels = 8;
    const step = Math.max(1, Math.ceil(n / maxLabels));
    series.forEach((pt, idx) => {
      if (idx % step !== 0 && idx !== n - 1) return;
      if (idx !== n - 1 && n - 1 - idx < step * 0.5) return;
      const lbl = svgEl("text", {
        x: xCenter(idx).toFixed(1),
        y: H - 10,
        "text-anchor": "middle",
        class: "hc-axis-label"
      });
      lbl.textContent = formatShortAxisDate(pt.date);
      svg.appendChild(lbl);
    });

    canvasEl.appendChild(svg);
  }

  function renderSleepStagesVisual(barEl, legendEl, deep, rem, light, awake, total, isAvg) {
    barEl.replaceChildren();
    legendEl.replaceChildren();
    const suffix = isAvg ? "/n" : "";
    [
      { key: "deep", label: "Deep", mins: deep },
      { key: "rem", label: "REM", mins: rem },
      { key: "light", label: "Light", mins: light },
      { key: "awake", label: "Awake", mins: awake }
    ].forEach((stg) => {
      if (stg.mins > 0) {
        const seg = document.createElement("div");
        seg.className = `sleep-seg sleep-seg-${stg.key}`;
        seg.style.width = `${(stg.mins / total) * 100}%`;
        seg.title = `${stg.label}: ${formatSleepMin(stg.mins)}${suffix}`;
        barEl.appendChild(seg);
      }
      const leg = document.createElement("span");
      leg.className = "sleep-legend-pill";
      const dot = document.createElement("span");
      dot.className = `sleep-dot sleep-dot-${stg.key}`;
      const txt = document.createElement("span");
      txt.textContent = `${stg.label} ${formatSleepMin(stg.mins)}${suffix} (${Math.round((stg.mins / total) * 100)}%)`;
      leg.appendChild(dot);
      leg.appendChild(txt);
      legendEl.appendChild(leg);
    });
  }

  function setupGoogleHealthHandlers() {
    // Preset Pills: Day, 7D Rollup, 14D, 30D, 7-Wk Block, Custom
    document.querySelectorAll("#ghealth-preset-pills .health-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = btn.getAttribute("data-preset") || "day";
        applyHealthPreset(preset);
      });
    });

    // Single-Day Stepper Controls
    const prevBtn = document.getElementById("btn-ghealth-prev-day");
    const nextBtn = document.getElementById("btn-ghealth-next-day");
    const latestBtn = document.getElementById("btn-ghealth-latest-day");
    const dayPicker = document.getElementById("ghealth-day-picker");

    if (prevBtn) {
      prevBtn.addEventListener("click", () => {
        ensureHealthFilterInitialized();
        healthFilter.preset = "day";
        healthFilter.selectedDate = shiftIsoDate(healthFilter.selectedDate, -1);
        healthFilter.initialized = true;
        renderGoogleHealthView();
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        ensureHealthFilterInitialized();
        healthFilter.preset = "day";
        healthFilter.selectedDate = shiftIsoDate(healthFilter.selectedDate, 1);
        healthFilter.initialized = true;
        renderGoogleHealthView();
      });
    }
    if (latestBtn) {
      latestBtn.addEventListener("click", () => {
        healthFilter.preset = "day";
        healthFilter.selectedDate = getLatestSyncedHealthDate();
        healthFilter.initialized = true;
        renderGoogleHealthView();
      });
    }
    if (dayPicker) {
      dayPicker.addEventListener("change", () => {
        if (dayPicker.value) {
          healthFilter.preset = "day";
          healthFilter.selectedDate = dayPicker.value;
          healthFilter.initialized = true;
          renderGoogleHealthView();
        }
      });
    }

    // Custom Date Range Controls
    const rangeStart = document.getElementById("ghealth-range-start");
    const rangeEnd = document.getElementById("ghealth-range-end");
    const syncRangeBtn = document.getElementById("btn-ghealth-sync-range");

    if (rangeStart) {
      rangeStart.addEventListener("change", () => {
        if (rangeStart.value) {
          healthFilter.preset = "custom";
          healthFilter.startDate = rangeStart.value;
          if (healthFilter.endDate && healthFilter.endDate < rangeStart.value) {
            healthFilter.endDate = rangeStart.value;
          }
          healthFilter.initialized = true;
          renderGoogleHealthView();
        }
      });
    }
    if (rangeEnd) {
      rangeEnd.addEventListener("change", () => {
        if (rangeEnd.value) {
          healthFilter.preset = "custom";
          healthFilter.endDate = rangeEnd.value;
          if (healthFilter.startDate && healthFilter.startDate > rangeEnd.value) {
            healthFilter.startDate = rangeEnd.value;
          }
          healthFilter.initialized = true;
          renderGoogleHealthView();
        }
      });
    }
    if (syncRangeBtn) {
      syncRangeBtn.addEventListener("click", () => {
        const win = getActiveHealthWindow();
        triggerGoogleHealthSync(win.startDate, win.endDate);
      });
    }

    // Clickable Fitbit Metric Tiles -> Toggle Interactive Chart Panel
    const openMetricChart = (metricKey) => {
      const cfg = getHealthChartConfig(metricKey);
      if (!cfg) return;
      if (healthChartState.activeMetric === metricKey) {
        healthChartState.activeMetric = null;
      } else {
        healthChartState.activeMetric = metricKey;
        healthChartState.chartType = cfg.defaultType || "bar";
      }
      renderGoogleHealthView();
      if (healthChartState.activeMetric) {
        const chartCard = document.getElementById("ghealth-chart-card");
        if (chartCard) {
          chartCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
    };

    document.querySelectorAll(".health-metric-clickable").forEach((tile) => {
      const metricKey = tile.getAttribute("data-metric");
      if (!metricKey) return;
      tile.addEventListener("click", () => openMetricChart(metricKey));
      tile.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          openMetricChart(metricKey);
        }
      });
    });

    document.querySelectorAll(".health-chart-type-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = btn.getAttribute("data-chart-type");
        if (t === "bar" || t === "line") {
          healthChartState.chartType = t;
          renderGoogleHealthView();
        }
      });
    });

    const closeChartBtn = document.getElementById("btn-close-health-chart");
    if (closeChartBtn) {
      closeChartBtn.addEventListener("click", () => {
        healthChartState.activeMetric = null;
        renderGoogleHealthView();
      });
    }

    const params = new URLSearchParams(window.location.search);
    const ghStatus = params.get("ghealth");
    if (ghStatus) {
      window.history.replaceState({}, document.title, window.location.pathname);
      switchPage("view-health");
      if (ghStatus === "connected") {
        showToast("Fitbit / Google Health connected & synced!");
      } else if (ghStatus === "denied") {
        showToast("Google Health authorization was cancelled");
      } else if (ghStatus === "not_configured") {
        showToast("Set GOOGLE_HEALTH_CLIENT_ID & SECRET first");
      } else {
        showToast("Google Health connection failed — check redirect URI & test user");
      }
    }
  }

  function renderAll() {
    renderProgressAndSidebar();
    renderWeekPills();
    renderTodayView();
    renderVolumeChart();
    renderScheduleView();
    renderStravaView();
    renderGoogleHealthView();
    renderReferenceViews();
  }

  function init() {
    setupThemeToggle();
    loadLocalCache();
    const detected = detectCurrentProgramDay();
    activeWeekNum = detected.week;
    activeDayIndex = detected.dayIndex;

    // Sidebar Links
    document.querySelectorAll(".side-link").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-target");
        if (target) switchPage(target);
      });
    });

    // Mobile Drawer Open/Close
    const btnOpen = document.getElementById("btn-open-sidebar");
    const btnClose = document.getElementById("btn-close-sidebar");
    const scrim = document.getElementById("drawer-scrim");
    if (btnOpen) btnOpen.addEventListener("click", () => setSidebarOpen(true));
    if (btnClose) btnClose.addEventListener("click", () => setSidebarOpen(false));
    if (scrim) scrim.addEventListener("click", () => setSidebarOpen(false));
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") setSidebarOpen(false);
    });

    const btnToday = document.getElementById("btn-today");
    const btnTodayMobile = document.getElementById("btn-today-mobile");
    if (btnToday) btnToday.addEventListener("click", jumpToToday);
    if (btnTodayMobile) btnTodayMobile.addEventListener("click", jumpToToday);

    const btnPrint = document.getElementById("btn-print-calendar");
    if (btnPrint) btnPrint.addEventListener("click", () => window.print());

    setupTimer();
    setupPaceLab();
    setupGymModeSwitch();
    setupBackupHandlers();
    setupStravaHandlers();
    setupGoogleHealthHandlers();
    renderAll();
    syncWithServer();
    fetchStravaStatus();
    fetchGoogleHealthStatus();

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") syncWithServer();
    });
    window.addEventListener("online", () => syncWithServer());
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
