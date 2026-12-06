/**
 * Target Half Marathon — 7-Week Training Tracker Frontend Logic
 * Strictly uses safe DOM creation APIs (createElement, textContent, replaceChildren)
 * and synchronizes state between the server SQLite database and browser localStorage.
 */

(function () {
  "use strict";

  const STORAGE_KEY = "target_half_marathon_progress_v1";
  const THEME_STORAGE_KEY = "target_half_marathon_theme";
  const DATA = window.PROGRAM_DATA;

  // In-memory state (CSRF token is held only in memory, never in localStorage)
  let csrfToken = "";
  let state = {
    logs: {}, // { [itemId]: { completed: boolean, updatedAt: number } }
    notes: {}, // { [dayId]: { note: string, updatedAt: number } }
    swaps: {} // { [weekId]: { order: number[], updatedAt: number } }
  };

  const DEFAULT_DAY_ORDER = [1, 2, 3, 4, 5, 6, 7];

  const CATEGORY_LABELS = {
    "gym-a": { pill: "Gym A", short: "Gym A" },
    "gym-b": { pill: "Gym B • Legs", short: "Gym B" },
    "gym-c": { pill: "Gym C • Mobility", short: "Gym C" },
    run: { pill: "Easy Run", short: "Run" },
    long: { pill: "Long Run", short: "Long" },
    rest: { pill: "Rest Day", short: "Rest" },
    race: { pill: "Race Day • 21.1K", short: "RACE" }
  };

  let activeWeekNum = 1;
  let activeDayIndex = 1; // 1 = Mon ... 7 = Sun
  let swapPanelOpen = false;
  let toastTimeoutId = null;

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
    if (entry && isValidDayOrder(entry.order)) {
      return entry.order.slice();
    }
    return DEFAULT_DAY_ORDER.slice();
  }

  function isWeekSwapped(weekNum) {
    const order = getWeekDayOrder(weekNum);
    return order.some((val, idx) => val !== idx + 1);
  }

  /**
   * Return the 7 calendar days of `weekObj` with their currently assigned routine
   * (taking into account any within-week routine swaps).
   */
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
        // Routine properties from the assigned routine day within the same week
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

  function loadLocalCache() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        if (parsed.logs && typeof parsed.logs === "object") {
          state.logs = parsed.logs;
        }
        if (parsed.notes && typeof parsed.notes === "object") {
          state.notes = parsed.notes;
        }
        if (parsed.swaps && typeof parsed.swaps === "object") {
          state.swaps = parsed.swaps;
        }
      }
    } catch (_err) {
      // Ignore storage access errors in private browsing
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
    if (el) {
      el.textContent = text;
      el.style.color = isWarning ? "var(--accent-amber)" : "var(--accent-green-bright)";
    }
    if (dot) {
      dot.classList.toggle("warning", Boolean(isWarning));
    }
  }

  function showToast(message) {
    const banner = document.getElementById("toast-banner");
    if (!banner) return;
    banner.textContent = message;
    banner.classList.add("visible");
    if (toastTimeoutId) {
      window.clearTimeout(toastTimeoutId);
    }
    toastTimeoutId = window.setTimeout(() => {
      banner.classList.remove("visible");
    }, 2200);
  }

  function isItemCompleted(itemId) {
    return Boolean(state.logs[itemId] && state.logs[itemId].completed);
  }

  /**
   * Compute completion metrics for a day object.
   * Handles optional items and alternative groups (e.g., Week 7 Sat Rest OR 15-min walk).
   */
  function getDayProgress(day) {
    let requiredUnits = 0;
    let completedUnits = 0;
    let anyTouched = false;
    const seenAltGroups = new Set();

    day.items.forEach((item) => {
      const done = isItemCompleted(item.id);
      if (done) {
        anyTouched = true;
      }
      if (item.optional) {
        return;
      }
      if (item.altGroup) {
        if (!seenAltGroups.has(item.altGroup)) {
          seenAltGroups.add(item.altGroup);
          requiredUnits += 1;
          const groupSatisfied = day.items
            .filter((x) => x.altGroup === item.altGroup)
            .some((x) => isItemCompleted(x.id));
          if (groupSatisfied) {
            completedUnits += 1;
          }
        }
      } else {
        requiredUnits += 1;
        if (done) {
          completedUnits += 1;
        }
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

  function computeOverallStats() {
    let totalDays = 0;
    let doneDays = 0;
    let totalRequiredUnits = 0;
    let doneRequiredUnits = 0;
    let totalPlannedKm = 0;
    let completedKm = 0;

    DATA.weeks.forEach((w) => {
      totalPlannedKm += w.runKm;
      w.days.forEach((d) => {
        totalDays += 1;
        const prog = getDayProgress(d);
        totalRequiredUnits += prog.requiredUnits;
        doneRequiredUnits += prog.completedUnits;
        if (prog.isComplete) {
          doneDays += 1;
        }
        d.items.forEach((item) => {
          if (item.km && isItemCompleted(item.id)) {
            completedKm += item.km;
          }
        });
      });
    });

    return {
      totalDays,
      doneDays,
      totalRequiredUnits,
      doneRequiredUnits,
      totalPlannedKm: Math.round(totalPlannedKm * 10) / 10,
      completedKm: Math.round(completedKm * 10) / 10
    };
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
    if (todayIso < DATA.meta.startDate) {
      return { week: 1, dayIndex: 1, isExactMatch: false };
    }
    if (todayIso > DATA.meta.raceDate) {
      return { week: DATA.weeks.length, dayIndex: 7, isExactMatch: false };
    }
    return { week: 1, dayIndex: 1, isExactMatch: false };
  }

  // Server Sync & API Calls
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
      if (serverData.csrfToken) {
        csrfToken = serverData.csrfToken;
      }

      // Merge local & server state using last-write-wins timestamp
      const mergedLogs = Object.assign({}, serverData.logs || {});
      Object.keys(state.logs).forEach((id) => {
        const localEntry = state.logs[id];
        const srvEntry = mergedLogs[id];
        if (!srvEntry || localEntry.updatedAt >= srvEntry.updatedAt) {
          mergedLogs[id] = localEntry;
        }
      });

      const mergedNotes = Object.assign({}, serverData.notes || {});
      Object.keys(state.notes).forEach((dayId) => {
        const localNote = state.notes[dayId];
        const srvNote = mergedNotes[dayId];
        if (!srvNote || localNote.updatedAt >= srvNote.updatedAt) {
          mergedNotes[dayId] = localNote;
        }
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
      if (!csrfToken) {
        await syncWithServer();
      }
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
    const currentlyDone = isItemCompleted(item.id);
    const nextDone = !currentlyDone;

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

    showToast(nextDone ? `Completed: ${item.name}` : `Unchecked: ${item.name}`);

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
      if (item.optional) {
        return;
      }
      if (item.altGroup) {
        if (!handledAltGroups.has(item.altGroup)) {
          handledAltGroups.add(item.altGroup);
          const groupItems = day.items.filter((x) => x.altGroup === item.altGroup);
          const alreadyDone = groupItems.some((x) => isItemCompleted(x.id));
          if (!alreadyDone && groupItems.length > 0) {
            batchUpdates.push({
              itemId: groupItems[0].id,
              completed: true,
              updatedAt: nowMs
            });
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
        ? `${day.dayName} (${day.displayDate}) marked complete!`
        : `${day.dayName} (${day.displayDate}) reset`
    );

    if (batchUpdates.length === 0) return;
    await postWithAutoSync("/api/day-batch", { items: batchUpdates });
  }

  async function saveDayNote(dayId, noteText) {
    const clean = (noteText || "").trim().slice(0, 500);
    const nowMs = Date.now();
    state.notes[dayId] = { note: clean, updatedAt: nowMs };
    saveLocalCache();
    showToast("Training note saved");

    await postWithAutoSync("/api/note", { dayId, note: clean, updatedAt: nowMs });
  }

  async function persistWeekSwap(weekId, order, updatedAt) {
    await postWithAutoSync("/api/swap", { weekId, order, updatedAt });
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
    if (dayA && dayB) {
      showToast(`Swapped ${dayA.shortDay} & ${dayB.shortDay} routines (Week ${weekNum})`);
    } else {
      showToast(`Routine swapped in Week ${weekNum}`);
    }

    await persistWeekSwap(wId, order, nowMs);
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
    await persistWeekSwap(wId, order, nowMs);
  }

  // Rendering Functions (Strictly createElement / textContent / replaceChildren)
  function renderHeaderStats() {
    const stats = computeOverallStats();
    const daysEl = document.getElementById("stat-days-done");
    const itemsEl = document.getElementById("stat-items-done");
    const kmEl = document.getElementById("stat-km-done");
    const fillEl = document.getElementById("overall-progress-fill");
    const pctEl = document.getElementById("overall-progress-pct");

    const pct =
      stats.totalRequiredUnits > 0
        ? Math.min(100, Math.round((stats.doneRequiredUnits / stats.totalRequiredUnits) * 100))
        : 0;

    if (daysEl) daysEl.textContent = `${stats.doneDays} / ${stats.totalDays}`;
    if (itemsEl) itemsEl.textContent = `${stats.doneRequiredUnits} / ${stats.totalRequiredUnits}`;
    if (kmEl) kmEl.textContent = `${stats.completedKm} / ${stats.totalPlannedKm} km`;
    if (fillEl) fillEl.style.width = `${pct}%`;
    if (pctEl) pctEl.textContent = `${pct}%`;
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
      if (doneCount === 7) btn.classList.add("completed");
      if (w.week === 4) btn.classList.add("is-easier");
      if (w.week === 6) btn.classList.add("is-peak");
      if (w.week === 7) btn.classList.add("is-race");

      const titleSpan = document.createElement("span");
      titleSpan.className = "week-pill-title";
      titleSpan.textContent = isWeekSwapped(w.week) ? `W${w.week}⇄` : `W${w.week}`;

      const tagSpan = document.createElement("span");
      tagSpan.className = "week-pill-tag";
      tagSpan.textContent = w.badge;

      const subSpan = document.createElement("span");
      subSpan.className = "week-pill-sub";
      subSpan.textContent = doneCount === 7 ? "7/7 ✓" : `${doneCount}/7`;

      btn.appendChild(titleSpan);
      btn.appendChild(tagSpan);
      btn.appendChild(subSpan);

      btn.addEventListener("click", () => {
        if (activeWeekNum !== w.week) {
          swapPanelOpen = false;
        }
        activeWeekNum = w.week;
        renderAll();
      });

      container.appendChild(btn);
    });
  }

  function renderDailyView() {
    const weekObj = DATA.weeks.find((w) => w.week === activeWeekNum) || DATA.weeks[0];
    const effectiveDays = getEffectiveDaysForWeek(weekObj);
    const dayObj =
      effectiveDays.find((d) => d.dayIndex === activeDayIndex) || effectiveDays[0];

    // Week dates & Phase banner
    const weekDatesEl = document.getElementById("selected-week-dates");
    if (weekDatesEl) {
      weekDatesEl.textContent = `Week ${weekObj.week} • ${weekObj.dates}`;
    }

    const phaseBanner = document.getElementById("phase-banner");
    if (phaseBanner) {
      phaseBanner.className = "phase-banner";
      if (weekObj.week === 4) phaseBanner.classList.add("phase-easier");
      if (weekObj.week === 6) phaseBanner.classList.add("phase-peak");
      if (weekObj.week === 7) phaseBanner.classList.add("phase-race");
    }

    const periodTag = document.getElementById("phase-period-tag");
    const gymTag = document.getElementById("phase-gym-tag");
    const kmTag = document.getElementById("phase-km-tag");
    const goalText = document.getElementById("phase-goal-text");

    if (periodTag) periodTag.textContent = weekObj.phase.period;
    if (gymTag) gymTag.textContent = `Gym: ${weekObj.phase.gym}`;
    if (kmTag) kmTag.textContent = `Runs: ${weekObj.runKmDisplay}`;
    if (goalText) goalText.textContent = weekObj.phase.goal;

    // 7-Day Tabs
    const dayTabsContainer = document.getElementById("day-tabs-container");
    if (dayTabsContainer) {
      dayTabsContainer.replaceChildren();
      effectiveDays.forEach((d) => {
        const prog = getDayProgress(d);
        const catInfo = CATEGORY_LABELS[d.category] || { short: "Plan" };
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `day-tab-btn status-${prog.status} cat-${d.category}`;
        if (d.dayIndex === activeDayIndex) {
          btn.classList.add("active");
        }
        if (d.isSwapped) {
          btn.classList.add("is-swapped");
        }

        const nameSpan = document.createElement("span");
        nameSpan.className = "day-tab-name";
        nameSpan.textContent = d.isSwapped ? `${d.shortDay}⇄` : d.shortDay;

        const numSpan = document.createElement("span");
        numSpan.className = "day-tab-num";
        numSpan.textContent = d.displayDate.split(" ")[1];

        const typeSpan = document.createElement("span");
        typeSpan.className = "day-tab-type";
        typeSpan.textContent = catInfo.short;

        const dotSpan = document.createElement("span");
        dotSpan.className = "day-status-dot";

        btn.appendChild(nameSpan);
        btn.appendChild(numSpan);
        btn.appendChild(typeSpan);
        btn.appendChild(dotSpan);

        btn.addEventListener("click", () => {
          if (activeDayIndex !== d.dayIndex) {
            swapPanelOpen = false;
          }
          activeDayIndex = d.dayIndex;
          renderAll();
        });

        dayTabsContainer.appendChild(btn);
      });
    }

    // Active Day Card Accent & Header
    const activeCard = document.getElementById("active-day-card");
    if (activeCard) {
      activeCard.className = `day-card cat-${dayObj.category}`;
    }

    const dateBadge = document.getElementById("day-date-badge");
    const catPill = document.getElementById("day-category-pill");
    const durationBadge = document.getElementById("day-duration-badge");
    const swappedBadge = document.getElementById("day-swapped-badge");
    const titleEl = document.getElementById("day-title");
    const purposeEl = document.getElementById("day-purpose");
    const quickFactsEl = document.getElementById("day-quick-facts");
    const btnSwapRoutine = document.getElementById("btn-swap-routine");
    const btnCompleteDay = document.getElementById("btn-complete-day");
    const swapPanel = document.getElementById("swap-routine-panel");
    const swapPanelTitle = document.getElementById("swap-panel-title");
    const btnResetWeekSwaps = document.getElementById("btn-reset-week-swaps");
    const btnCloseSwapPanel = document.getElementById("btn-close-swap-panel");
    const swapDaysGrid = document.getElementById("swap-days-grid");
    const dayFill = document.getElementById("day-progress-fill");
    const dayLabel = document.getElementById("day-progress-label");

    const catInfo = CATEGORY_LABELS[dayObj.category] || { pill: "Session" };

    if (dateBadge) dateBadge.textContent = `${dayObj.dayName}, ${dayObj.displayDate}`;
    if (catPill) {
      catPill.textContent = catInfo.pill;
      catPill.className = `day-category-pill cat-${dayObj.category}`;
    }
    if (durationBadge) durationBadge.textContent = dayObj.duration;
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

    // Render Quick-Facts Strip
    if (quickFactsEl) {
      quickFactsEl.replaceChildren();
      dayObj.quickFacts.forEach((f) => {
        const pill = document.createElement("div");
        pill.className = "quick-fact-pill";

        const lbl = document.createElement("span");
        lbl.className = "quick-fact-label";
        lbl.textContent = f.label;

        const val = document.createElement("span");
        val.className = "quick-fact-value";
        val.textContent = f.value;

        pill.appendChild(lbl);
        pill.appendChild(val);
        quickFactsEl.appendChild(pill);
      });
    }

    if (btnSwapRoutine) {
      btnSwapRoutine.setAttribute("aria-expanded", swapPanelOpen ? "true" : "false");
      btnSwapRoutine.classList.toggle("active", swapPanelOpen);
      btnSwapRoutine.onclick = () => {
        swapPanelOpen = !swapPanelOpen;
        renderDailyView();
      };
    }

    if (swapPanel) {
      swapPanel.classList.toggle("hidden", !swapPanelOpen);
    }
    if (swapPanelTitle) {
      swapPanelTitle.textContent = `Swap ${dayObj.dayName}'s routine (${dayObj.calendarLabel}) with another day in Week ${weekObj.week}:`;
    }
    if (btnResetWeekSwaps) {
      const weekHasSwaps = isWeekSwapped(weekObj.week);
      btnResetWeekSwaps.classList.toggle("hidden", !weekHasSwaps);
      btnResetWeekSwaps.onclick = () => resetWeekSwaps(weekObj.week);
    }
    if (btnCloseSwapPanel) {
      btnCloseSwapPanel.onclick = () => {
        swapPanelOpen = false;
        renderDailyView();
      };
    }
    if (swapDaysGrid && swapPanelOpen) {
      swapDaysGrid.replaceChildren();
      effectiveDays.forEach((otherDay) => {
        if (otherDay.dayIndex === dayObj.dayIndex) return;

        const optBtn = document.createElement("button");
        optBtn.type = "button";
        optBtn.className = "swap-day-option";
        if (otherDay.isSwapped) {
          optBtn.classList.add("is-swapped");
        }

        const optTop = document.createElement("div");
        optTop.className = "swap-opt-top";

        const optDay = document.createElement("span");
        optDay.className = "swap-opt-day";
        optDay.textContent = `${otherDay.shortDay}, ${otherDay.displayDate}`;

        const optBadge = document.createElement("span");
        optBadge.className = "swap-opt-badge";
        optBadge.textContent = otherDay.isSwapped
          ? `Orig: ${otherDay.originalShortDay} ⇄`
          : "⇄ Swap";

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

    const dayProg = getDayProgress(dayObj);
    if (btnCompleteDay) {
      if (dayProg.isComplete) {
        btnCompleteDay.textContent = "✓ Done (Reset)";
        btnCompleteDay.classList.add("all-done");
      } else {
        btnCompleteDay.textContent = "Mark Day Done";
        btnCompleteDay.classList.remove("all-done");
      }
      btnCompleteDay.onclick = () => toggleEntireDay(dayObj);
    }

    if (dayFill) {
      const pct =
        dayProg.requiredUnits > 0
          ? Math.min(100, Math.round((dayProg.completedUnits / dayProg.requiredUnits) * 100))
          : 0;
      dayFill.style.width = `${pct}%`;
    }
    if (dayLabel) {
      dayLabel.textContent = `${dayProg.completedUnits} of ${dayProg.requiredUnits} done`;
    }

    // Exercise List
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

    // Daily Note Input
    const noteInput = document.getElementById("day-note-input");
    const btnSaveNote = document.getElementById("btn-save-note");
    if (noteInput) {
      const savedNote = state.notes[dayObj.id] ? state.notes[dayObj.id].note : "";
      if (document.activeElement !== noteInput) {
        noteInput.value = savedNote;
      }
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
  }

  function renderRaceCountdown() {
    const badge = document.getElementById("race-countdown-badge");
    if (!badge || !DATA.meta || !DATA.meta.raceDate) return;
    const now = new Date();
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const parts = DATA.meta.raceDate.split("-").map(Number);
    const raceUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    const diffDays = Math.round((raceUtc - todayUtc) / 86400000);
    if (diffDays > 1) {
      badge.textContent = `${diffDays} DAYS TO RACE`;
    } else if (diffDays === 1) {
      badge.textContent = "TOMORROW IS RACE DAY!";
    } else if (diffDays === 0) {
      badge.textContent = "RACE DAY • 21.1 KM!";
    } else {
      badge.textContent = "HALF MARATHON DONE!";
    }
  }

  function renderVolumeChart() {
    const chart = document.getElementById("volume-chart-container");
    if (!chart) return;
    chart.replaceChildren();
    const maxKm = Math.max(...DATA.weeks.map((w) => w.runKm), 1);

    DATA.weeks.forEach((w) => {
      const col = document.createElement("button");
      col.type = "button";
      col.className = "vol-bar-col";
      if (w.week === activeWeekNum) col.classList.add("is-active");
      if (w.week === 4) col.classList.add("is-easier");
      if (w.week === 6) col.classList.add("is-peak");
      if (w.week === DATA.weeks.length) col.classList.add("is-race");
      col.title = `Week ${w.week} (${w.dates}): ${w.runKmDisplay}`;

      const kmLabel = document.createElement("span");
      kmLabel.className = "vol-bar-km";
      kmLabel.textContent = `${w.runKm}`;

      const barTrack = document.createElement("div");
      barTrack.className = "vol-bar-track";

      const barFill = document.createElement("div");
      barFill.className = "vol-bar-fill";
      barFill.style.height = `${Math.max(18, Math.round((w.runKm / maxKm) * 100))}%`;
      barTrack.appendChild(barFill);

      const wkLabel = document.createElement("span");
      wkLabel.className = "vol-bar-wk";
      wkLabel.textContent = w.week === DATA.weeks.length ? "RACE" : `W${w.week}`;

      col.appendChild(kmLabel);
      col.appendChild(barTrack);
      col.appendChild(wkLabel);

      col.addEventListener("click", () => {
        activeWeekNum = w.week;
        activeDayIndex = 1;
        switchTab("view-daily");
        renderAll();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });

      chart.appendChild(col);
    });
  }

  function renderCalendarView() {
    renderVolumeChart();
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
        if (d.isSwapped) {
          cell.classList.add("is-swapped");
        }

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
            ? "✓ Done"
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
          switchTab("view-daily");
          renderAll();
          window.scrollTo({ top: 0, behavior: "smooth" });
        });

        grid.appendChild(cell);
      });

      card.appendChild(header);
      card.appendChild(grid);
      container.appendChild(card);
    });
  }

  function renderGuidesView() {
    const objEl = document.getElementById("guide-objective-text");
    if (objEl && !objEl.textContent) {
      objEl.textContent = DATA.meta.objective;
    }

    const whyEl = document.getElementById("guide-why-structure");
    if (whyEl && !whyEl.textContent) {
      whyEl.textContent = DATA.meta.whyStructure;
    }

    // Section 1: Weekly Structure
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

    // Section 2: Running Pace & Fuelling Guide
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

    // Section 3: Adjustments & Golden Rules
    const adjContainer = document.getElementById("guide-adjustments-list");
    if (adjContainer && adjContainer.childElementCount === 0 && DATA.adjustments) {
      DATA.adjustments.forEach((adj) => {
        const item = document.createElement("div");
        item.className = `guide-row-item sev-${adj.severity || "info"}`;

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

        item.appendChild(top);
        item.appendChild(sub);
        adjContainer.appendChild(item);
      });
    }

    // Section 4: Gym Sessions A, B, C
    const prinEl = document.getElementById("guide-strength-principle");
    if (prinEl && !prinEl.textContent) {
      prinEl.textContent = DATA.meta.strengthPrinciple;
    }
    const effEl = document.getElementById("guide-strength-effort");
    if (effEl && !effEl.textContent) {
      effEl.textContent = `Key Effort Rule: ${DATA.meta.strengthEffort}`;
    }

    const strengthContainer = document.getElementById("guide-strength-sessions");
    if (strengthContainer && strengthContainer.childElementCount === 0) {
      Object.values(DATA.strengthTemplates).forEach((tpl) => {
        const box = document.createElement("div");
        box.className = "strength-template-box";

        const hdr = document.createElement("div");
        hdr.className = "strength-template-header";

        const h3 = document.createElement("h3");
        h3.className = "strength-template-title";
        h3.textContent = tpl.title;

        const durPill = document.createElement("span");
        durPill.className = "guide-row-pill";
        durPill.textContent = tpl.duration;

        hdr.appendChild(h3);
        hdr.appendChild(durPill);
        box.appendChild(hdr);

        const sub = document.createElement("p");
        sub.className = "strength-template-sub";
        sub.textContent = tpl.subtitle;
        box.appendChild(sub);

        tpl.exercises.forEach((ex) => {
          const row = document.createElement("div");
          row.className = "strength-ex-row";

          const nameSpan = document.createElement("span");
          nameSpan.textContent = ex.name;

          const setsSpan = document.createElement("span");
          setsSpan.className = "strength-ex-sets";
          setsSpan.textContent = ex.std;

          row.appendChild(nameSpan);
          row.appendChild(setsSpan);
          box.appendChild(row);
        });

        strengthContainer.appendChild(box);
      });
    }

    // Section 5: 7-Week Mileage Progression Table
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

    // Section 6: Phase Periodization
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

  function switchTab(targetId) {
    document.querySelectorAll(".tab-view").forEach((section) => {
      section.classList.toggle("active", section.id === targetId);
    });
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-target") === targetId);
    });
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
              if (imported.logs && typeof imported.logs === "object") {
                Object.assign(state.logs, imported.logs);
              }
              if (imported.notes && typeof imported.notes === "object") {
                Object.assign(state.notes, imported.notes);
              }
              if (imported.swaps && typeof imported.swaps === "object") {
                Object.assign(state.swaps, imported.swaps);
              }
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
      metaTheme.setAttribute("content", normalized === "light" ? "#f2f6f4" : "#070e0c");
    }
    const btnTheme = document.getElementById("btn-theme-toggle");
    if (btnTheme) {
      btnTheme.textContent = normalized === "light" ? "☾ Dark" : "☀ Light";
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, normalized);
    } catch (_err) {
      // Ignore storage errors
    }
  }

  function setupThemeToggle() {
    let savedTheme = "dark";
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === "light" || stored === "dark") {
        savedTheme = stored;
      }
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
        showToast(`${next === "light" ? "Light" : "Dark"} theme enabled`);
      });
    }
  }

  function renderAll() {
    renderRaceCountdown();
    renderHeaderStats();
    renderWeekPills();
    renderDailyView();
    renderCalendarView();
    renderGuidesView();
  }

  function init() {
    setupThemeToggle();
    loadLocalCache();
    const detected = detectCurrentProgramDay();
    activeWeekNum = detected.week;
    activeDayIndex = detected.dayIndex;

    // Navigation listeners
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-target");
        if (target) switchTab(target);
      });
    });

    const btnToday = document.getElementById("btn-today");
    if (btnToday) {
      btnToday.addEventListener("click", () => {
        const cur = detectCurrentProgramDay();
        activeWeekNum = cur.week;
        activeDayIndex = cur.dayIndex;
        switchTab("view-daily");
        renderAll();
        showToast(
          cur.isExactMatch
            ? "Jumped to Today's session"
            : `Program starts Dec 7 — showing Week ${cur.week}, Day ${cur.dayIndex}`
        );
      });
    }

    const btnPrint = document.getElementById("btn-print-calendar");
    if (btnPrint) {
      btnPrint.addEventListener("click", () => {
        window.print();
      });
    }

    setupBackupHandlers();
    renderAll();
    syncWithServer();

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        syncWithServer();
      }
    });
    window.addEventListener("online", () => {
      syncWithServer();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
