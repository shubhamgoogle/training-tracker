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
        whisper.textContent = "Week 4 (Easier): Volume drops on purpose to recover — keep all gym sessions to 2 sets.";
        whisper.classList.remove("hidden");
        whisper.classList.add("is-easier");
      } else if (weekObj.week === 7) {
        whisper.textContent = "Week 7 (Taper): Gym A & B stay light at ½ volume (no new exercises). Skip Gym C Saturday so legs are fresh for 21.1 km!";
        whisper.classList.remove("hidden");
      } else if ((weekObj.week === 5 || weekObj.week === 6) && dayObj.category === "long") {
        whisper.textContent = "Fuelling Practice: Take a gel or banana every 5 km on today's long run + 1-min walk breaks every 2–3 km if needed.";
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
        ? "2 Sets • Recovery"
        : activeGymPreviewMode === "taper"
        ? "½ Volume • Light"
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

  function renderAll() {
    renderProgressAndSidebar();
    renderWeekPills();
    renderTodayView();
    renderVolumeChart();
    renderScheduleView();
    renderStravaView();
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
    renderAll();
    syncWithServer();
    fetchStravaStatus();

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
