#!/usr/bin/env python3
"""Target Half Marathon — 7-Week Training Tracker Backend Server.

Provides a lightweight, zero-dependency HTTP server and SQLite persistence layer
compatible with Google Cloud Run and mobile web browsers.
"""

import collections
import concurrent.futures
import csv
import datetime
import hashlib
import hmac
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import logging
import math
import mimetypes
import os
import re
import secrets
import sqlite3
import ssl
import threading
import time
import urllib.error
from urllib.parse import parse_qs, urlencode, urlparse
import urllib.request

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("marathon_tracker")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.realpath(os.path.join(BASE_DIR, "static"))
DEFAULT_DATA_DIR = os.path.join(BASE_DIR, "data")
PERSISTENT_DIR = os.environ.get("PERSISTENT_DIR", DEFAULT_DATA_DIR)
DB_PATH = os.environ.get("DB_PATH", os.path.join(DEFAULT_DATA_DIR, "tracker.db"))
SNAPSHOT_PATH = os.environ.get(
    "SNAPSHOT_PATH", os.path.join(PERSISTENT_DIR, "state_backup.json")
)

# Strict allow-list patterns for input validation
ITEM_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
DAY_ID_PATTERN = re.compile(r"^w([1-9]|1[0-6])-d[1-7]$")
WEEK_ID_PATTERN = re.compile(r"^w([1-9]|1[0-6])$")
DEFAULT_DAY_ORDER = [1, 2, 3, 4, 5, 6, 7]
MAX_BODY_BYTES = 65536
MAX_CSV_BODY_BYTES = 2 * 1024 * 1024  # 2 MB cap for Strava activities.csv upload
MAX_NOTE_LENGTH = 500
ISO_DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
ACTIVITY_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
ALLOWED_HOST_PATTERN = re.compile(
    r"^(127\.0\.0\.1|localhost)(:\d{1,5})?$|^[a-z0-9-]+(\.[a-z0-9-]+)?\.run\.app$"
)
STRAVA_RUN_SPORTS = frozenset({"run", "trailrun", "trail run", "virtualrun", "virtual run"})
STRAVA_OAUTH_TTL_SEC = 600  # 10-minute OAuth state validity
STRAVA_FETCH_AFTER_EPOCH = int(
    datetime.datetime(2026, 11, 1, 0, 0, tzinfo=datetime.timezone.utc).timestamp()
)
GOOGLE_HEALTH_NUTRITION_SCOPE = (
    "https://www.googleapis.com/auth/googlehealth.nutrition.readonly"
)
GOOGLE_HEALTH_SCOPES = (
    "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly "
    "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly "
    "https://www.googleapis.com/auth/googlehealth.sleep.readonly "
    + GOOGLE_HEALTH_NUTRITION_SCOPE
)
GOOGLE_ALLOWED_URL_PREFIXES = (
    "https://oauth2.googleapis.com/",
    "https://health.googleapis.com/",
)


def _read_local_env_py_vars() -> dict[str, str]:
    """Safely parse KEY=VALUE or KEY='VALUE' lines from local env.py (dev-only, excluded from Docker/git)."""
    env_path = os.path.join(BASE_DIR, "env.py")
    if not os.path.isfile(env_path):
        return {}
    result: dict[str, str] = {}
    try:
        with open(env_path, "r", encoding="utf-8") as f:
            for raw_line in f:
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, val = line.split("=", 1)
                key = key.strip()
                val = val.strip()
                if not re.match(r"^[A-Z0-9_]+$", key):
                    continue
                if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
                    val = val[1:-1].strip()
                if val:
                    result[key] = val
    except OSError:
        pass
    return result


def get_strava_config() -> tuple[str, str]:
    """Read Strava OAuth credentials from environment variables (or local dev env.py)."""
    client_id = os.environ.get("STRAVA_CLIENT_ID", "").strip()
    client_secret = os.environ.get("STRAVA_CLIENT_SECRET", "").strip()
    if not client_id or not client_secret:
        local_vars = _read_local_env_py_vars()
        client_id = client_id or local_vars.get("STRAVA_CLIENT_ID", "")
        client_secret = client_secret or local_vars.get("STRAVA_CLIENT_SECRET", "")
    return client_id, client_secret


def get_google_health_config() -> tuple[str, str]:
    """Read Google Health API OAuth credentials from environment variables (or local dev env.py)."""
    client_id = os.environ.get("GOOGLE_HEALTH_CLIENT_ID", "").strip()
    client_secret = os.environ.get("GOOGLE_HEALTH_CLIENT_SECRET", "").strip()
    if not client_id or not client_secret:
        local_vars = _read_local_env_py_vars()
        client_id = client_id or local_vars.get("GOOGLE_HEALTH_CLIENT_ID", "")
        client_secret = client_secret or local_vars.get("GOOGLE_HEALTH_CLIENT_SECRET", "")
    return client_id, client_secret


def is_valid_day_order(order: object) -> bool:
    """Validate that order is a 7-element permutation of [1, 2, 3, 4, 5, 6, 7]."""
    if not isinstance(order, list) or len(order) != 7:
        return False
    if not all(isinstance(x, int) and not isinstance(x, bool) for x in order):
        return False
    return sorted(order) == DEFAULT_DAY_ORDER

# Rate limiting configuration (per IP)
RATE_LIMIT_WINDOW_SEC = 60
RATE_LIMIT_MAX_REQUESTS = 240
_rate_limit_lock = threading.Lock()
_rate_limit_store: dict[str, collections.deque] = collections.defaultdict(
    collections.deque
)

# Database lock for thread safety across requests
_db_lock = threading.Lock()


def get_secret_key() -> bytes:
    """Resolve secret key securely without hardcoded literals.

    Resolution order: Environment -> Persistent Volume Secret File -> Local Secret File -> Cryptographic RNG.
    """
    env_secret = os.environ.get("SESSION_SECRET_KEY")
    if env_secret:
        return env_secret.encode("utf-8")

    candidate_files = [
        os.path.join(PERSISTENT_DIR, ".session_secret"),
        os.path.join(DEFAULT_DATA_DIR, ".session_secret"),
    ]
    for secret_file in candidate_files:
        if os.path.exists(secret_file):
            try:
                with open(secret_file, "rb") as f:
                    data = f.read().strip()
                    if len(data) >= 32:
                        return data
            except OSError:
                pass

    logger.warning(
        "Generating new session secret key and persisting to storage."
    )
    generated = secrets.token_hex(32).encode("utf-8")
    for secret_file in candidate_files:
        try:
            parent = os.path.dirname(os.path.abspath(secret_file))
            if parent:
                os.makedirs(parent, exist_ok=True)
            with open(secret_file, "wb") as f:
                f.write(generated)
            os.chmod(secret_file, 0o600)
        except OSError:
            pass
    return generated


SECRET_KEY = get_secret_key()

# TODO(security): For multi-user deployments, integrate OAuth 2.0 / OpenID Connect,
# MFA, and leaked-password detection. Currently designed as a single-user personal
# workout tracker with HMAC-signed HttpOnly session cookies and Synchronizer CSRF tokens.
SESSION_TTL_SECONDS = 86400 * 30  # 30-day finite session expiration


def _read_state_from_conn(conn: sqlite3.Connection) -> dict:
    """Read logs, notes, and swaps from an open SQLite connection."""
    cur = conn.cursor()
    cur.execute("SELECT item_id, completed, updated_at FROM exercise_logs")
    logs = {
        row[0]: {"completed": bool(row[1]), "updatedAt": int(row[2])}
        for row in cur.fetchall()
    }
    cur.execute("SELECT day_id, note, updated_at FROM day_notes")
    notes = {
        row[0]: {"note": str(row[1]), "updatedAt": int(row[2])}
        for row in cur.fetchall()
    }
    cur.execute("SELECT week_id, day_order, updated_at FROM week_swaps")
    swaps = {}
    for row in cur.fetchall():
        try:
            parsed_order = json.loads(str(row[1]))
            if is_valid_day_order(parsed_order):
                swaps[row[0]] = {
                    "order": parsed_order,
                    "updatedAt": int(row[2]),
                }
        except ValueError:
            pass
    cur.execute(
        """
        SELECT activity_id, name, sport_type, start_date, distance_km,
               moving_time_sec, elev_gain_m, avg_hr, source
        FROM strava_activities
        ORDER BY start_date DESC, activity_id DESC
        """
    )
    strava_activities = [
        {
            "activityId": str(row[0]),
            "name": str(row[1]),
            "sportType": str(row[2]),
            "startDate": str(row[3]),
            "distanceKm": round(float(row[4]), 2),
            "movingTimeSec": int(row[5]),
            "elevGainM": round(float(row[6]), 1),
            "avgHr": round(float(row[7]), 1) if row[7] is not None else None,
            "source": str(row[8]),
        }
        for row in cur.fetchall()
    ]
    cur.execute(
        """
        SELECT metric_date, sleep_min, sleep_deep_min, sleep_rem_min, sleep_light_min,
               sleep_awake_min, sleep_score, rhr_bpm, hrv_ms, spo2_pct, resp_rate, vo2_max,
               weight_kg, body_fat_pct, steps, calories_burned, active_zone_min,
               active_min_mod_vig, distance_km, food_kcal, protein_g, carbs_g,
               fat_g, fiber_g, sugar_g, sodium_mg, water_ml, updated_at
        FROM health_daily_metrics
        ORDER BY metric_date DESC
        """
    )
    health_metrics = [
        {
            "date": str(row[0]),
            "sleepMin": int(row[1]) if row[1] is not None else None,
            "sleepDeepMin": int(row[2]) if row[2] is not None else None,
            "sleepRemMin": int(row[3]) if row[3] is not None else None,
            "sleepLightMin": int(row[4]) if row[4] is not None else None,
            "sleepAwakeMin": int(row[5]) if row[5] is not None else None,
            "sleepScore": int(row[6]) if row[6] is not None else None,
            "rhrBpm": round(float(row[7]), 1) if row[7] is not None else None,
            "hrvMs": round(float(row[8]), 1) if row[8] is not None else None,
            "spo2Pct": round(float(row[9]), 1) if row[9] is not None else None,
            "respRate": round(float(row[10]), 1) if row[10] is not None else None,
            "vo2Max": round(float(row[11]), 1) if row[11] is not None else None,
            "weightKg": round(float(row[12]), 2) if row[12] is not None else None,
            "bodyFatPct": round(float(row[13]), 1) if row[13] is not None else None,
            "steps": int(row[14]) if row[14] is not None else None,
            "caloriesBurned": int(row[15]) if row[15] is not None else None,
            "activeZoneMin": int(row[16]) if row[16] is not None else None,
            "activeMinModVig": int(row[17]) if row[17] is not None else None,
            "distanceKm": round(float(row[18]), 2) if row[18] is not None else None,
            "foodKcal": int(row[19]) if row[19] is not None else None,
            "proteinG": round(float(row[20]), 1) if row[20] is not None else None,
            "carbsG": round(float(row[21]), 1) if row[21] is not None else None,
            "fatG": round(float(row[22]), 1) if row[22] is not None else None,
            "fiberG": round(float(row[23]), 1) if row[23] is not None else None,
            "sugarG": round(float(row[24]), 1) if row[24] is not None else None,
            "sodiumMg": round(float(row[25]), 0) if row[25] is not None else None,
            "waterMl": int(row[26]) if row[26] is not None else None,
            "updatedAt": int(row[27]),
        }
        for row in cur.fetchall()
    ]
    cur.execute(
        """
        SELECT exercise_id, start_date, name, exercise_type, duration_sec,
               calories, distance_km, steps, avg_hr, active_zone_min
        FROM health_exercises
        ORDER BY start_date DESC, exercise_id DESC
        LIMIT 80
        """
    )
    health_exercises = [
        {
            "exerciseId": str(row[0]),
            "startDate": str(row[1]),
            "name": str(row[2]),
            "exerciseType": str(row[3]),
            "durationSec": int(row[4]),
            "calories": int(row[5]) if row[5] is not None else None,
            "distanceKm": round(float(row[6]), 2) if row[6] is not None else None,
            "steps": int(row[7]) if row[7] is not None else None,
            "avgHr": round(float(row[8]), 1) if row[8] is not None else None,
            "activeZoneMin": int(row[9]) if row[9] is not None else None,
        }
        for row in cur.fetchall()
    ]
    cur.execute(
        """
        SELECT log_id, log_date, meal_type, food_name, calories,
               protein_g, carbs_g, fat_g, fiber_g
        FROM health_nutrition_logs
        ORDER BY log_date DESC, log_id DESC
        LIMIT 120
        """
    )
    health_nutrition_logs = [
        {
            "logId": str(row[0]),
            "logDate": str(row[1]),
            "mealType": str(row[2]),
            "foodName": str(row[3]),
            "calories": int(row[4]) if row[4] is not None else None,
            "proteinG": round(float(row[5]), 1) if row[5] is not None else None,
            "carbsG": round(float(row[6]), 1) if row[6] is not None else None,
            "fatG": round(float(row[7]), 1) if row[7] is not None else None,
            "fiberG": round(float(row[8]), 1) if row[8] is not None else None,
        }
        for row in cur.fetchall()
    ]
    return {
        "logs": logs,
        "notes": notes,
        "swaps": swaps,
        "stravaActivities": strava_activities,
        "healthMetrics": health_metrics,
        "healthExercises": health_exercises,
        "healthNutritionLogs": health_nutrition_logs,
    }


def _save_snapshot(conn: sqlite3.Connection) -> None:
    """Persist full database state to SNAPSHOT_PATH (backed by Cloud Storage volume in Cloud Run)."""
    try:
        snapshot_dir = os.path.dirname(os.path.abspath(SNAPSHOT_PATH))
        if snapshot_dir:
            os.makedirs(snapshot_dir, exist_ok=True)
        state_data = _read_state_from_conn(conn)
        payload = json.dumps(state_data)
        with open(SNAPSHOT_PATH, "w", encoding="utf-8") as f:
            f.write(payload)
    except OSError:
        logger.warning("Could not write state snapshot to %s", SNAPSHOT_PATH)


def _restore_from_snapshot(conn: sqlite3.Connection) -> None:
    """Restore saved logs, notes, and swaps from persistent SNAPSHOT_PATH on container startup."""
    if not os.path.exists(SNAPSHOT_PATH):
        return
    try:
        with open(SNAPSHOT_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            return
    except (OSError, ValueError):
        logger.warning("Could not read state snapshot from %s", SNAPSHOT_PATH)
        return

    logs = data.get("logs", {})
    notes = data.get("notes", {})
    swaps = data.get("swaps", {})

    if isinstance(logs, dict):
        log_rows = []
        for item_id, meta in list(logs.items())[:1000]:
            if (
                isinstance(item_id, str)
                and ITEM_ID_PATTERN.match(item_id)
                and isinstance(meta, dict)
            ):
                completed = meta.get("completed")
                updated_at = meta.get("updatedAt")
                if (
                    isinstance(completed, bool)
                    and isinstance(updated_at, int)
                    and updated_at >= 0
                ):
                    log_rows.append((item_id, 1 if completed else 0, updated_at))
        if log_rows:
            conn.executemany(
                """
                INSERT INTO exercise_logs (item_id, completed, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(item_id) DO UPDATE SET
                    completed = excluded.completed,
                    updated_at = excluded.updated_at
                WHERE excluded.updated_at >= exercise_logs.updated_at
                """,
                log_rows,
            )

    if isinstance(notes, dict):
        note_rows = []
        for day_id, meta in list(notes.items())[:100]:
            if (
                isinstance(day_id, str)
                and DAY_ID_PATTERN.match(day_id)
                and isinstance(meta, dict)
            ):
                note = meta.get("note")
                updated_at = meta.get("updatedAt")
                if (
                    isinstance(note, str)
                    and len(note) <= MAX_NOTE_LENGTH
                    and isinstance(updated_at, int)
                    and updated_at >= 0
                ):
                    note_rows.append((day_id, note.strip(), updated_at))
        if note_rows:
            conn.executemany(
                """
                INSERT INTO day_notes (day_id, note, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(day_id) DO UPDATE SET
                    note = excluded.note,
                    updated_at = excluded.updated_at
                WHERE excluded.updated_at >= day_notes.updated_at
                """,
                note_rows,
            )

    if isinstance(swaps, dict):
        swap_rows = []
        for week_id, meta in list(swaps.items())[:20]:
            if (
                isinstance(week_id, str)
                and WEEK_ID_PATTERN.match(week_id)
                and isinstance(meta, dict)
            ):
                order = meta.get("order")
                updated_at = meta.get("updatedAt")
                if (
                    is_valid_day_order(order)
                    and isinstance(updated_at, int)
                    and not isinstance(updated_at, bool)
                    and updated_at >= 0
                ):
                    swap_rows.append((week_id, json.dumps(order), updated_at))
        if swap_rows:
            conn.executemany(
                """
                INSERT INTO week_swaps (week_id, day_order, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(week_id) DO UPDATE SET
                    day_order = excluded.day_order,
                    updated_at = excluded.updated_at
                WHERE excluded.updated_at >= week_swaps.updated_at
                """,
                swap_rows,
            )

    activities = data.get("stravaActivities", [])
    if isinstance(activities, list):
        act_rows = []
        for act in activities[:500]:
            if not isinstance(act, dict):
                continue
            aid = str(act.get("activityId", "")).strip()
            sdate = str(act.get("startDate", "")).strip()
            dist = act.get("distanceKm")
            mtime = act.get("movingTimeSec", 0)
            elev = act.get("elevGainM", 0)
            hr = act.get("avgHr")
            name = str(act.get("name", "Run")).strip()[:120] or "Run"
            sport = str(act.get("sportType", "Run")).strip()[:32] or "Run"
            src = str(act.get("source", "oauth")).strip()[:16] or "oauth"
            if (
                ACTIVITY_ID_PATTERN.match(aid)
                and ISO_DATE_PATTERN.match(sdate)
                and isinstance(dist, (int, float))
                and math.isfinite(dist)
                and 0 < float(dist) <= 250
            ):
                act_rows.append(
                    (
                        aid,
                        name,
                        sport,
                        sdate,
                        round(float(dist), 2),
                        max(0, int(mtime)) if isinstance(mtime, (int, float)) else 0,
                        max(0.0, round(float(elev), 1)) if isinstance(elev, (int, float)) else 0.0,
                        round(float(hr), 1) if isinstance(hr, (int, float)) and 30 <= float(hr) <= 240 else None,
                        src,
                    )
                )
        if act_rows:
            conn.executemany(
                """
                INSERT INTO strava_activities (
                    activity_id, name, sport_type, start_date, distance_km,
                    moving_time_sec, elev_gain_m, avg_hr, source
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(activity_id) DO UPDATE SET
                    name = excluded.name,
                    sport_type = excluded.sport_type,
                    start_date = excluded.start_date,
                    distance_km = excluded.distance_km,
                    moving_time_sec = excluded.moving_time_sec,
                    elev_gain_m = excluded.elev_gain_m,
                    avg_hr = excluded.avg_hr,
                    source = excluded.source
                """,
                act_rows,
            )

    h_metrics = data.get("healthMetrics", [])
    if isinstance(h_metrics, list):
        h_rows = []
        for m in h_metrics[:240]:
            if not isinstance(m, dict):
                continue
            mdate = str(m.get("date", "")).strip()
            if not ISO_DATE_PATTERN.match(mdate):
                continue

            def _opt_int(key: str, lo: int, hi: int) -> int | None:
                v = m.get(key)
                if isinstance(v, (int, float)) and not isinstance(v, bool) and lo <= v <= hi:
                    return int(round(v))
                return None

            def _opt_flt(key: str, lo: float, hi: float, nd: int = 1) -> float | None:
                v = m.get(key)
                if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and lo <= float(v) <= hi:
                    return round(float(v), nd)
                return None

            upd = m.get("updatedAt", 0)
            h_rows.append(
                (
                    mdate,
                    _opt_int("sleepMin", 0, 1440),
                    _opt_int("sleepDeepMin", 0, 1440),
                    _opt_int("sleepRemMin", 0, 1440),
                    _opt_int("sleepLightMin", 0, 1440),
                    _opt_int("sleepAwakeMin", 0, 1440),
                    _opt_int("sleepScore", 1, 100),
                    _opt_flt("rhrBpm", 25, 180, 1),
                    _opt_flt("hrvMs", 1, 300, 1),
                    _opt_flt("spo2Pct", 70, 100, 1),
                    _opt_flt("respRate", 4, 60, 1),
                    _opt_flt("vo2Max", 10, 100, 1),
                    _opt_flt("weightKg", 20, 300, 2),
                    _opt_flt("bodyFatPct", 2, 70, 1),
                    _opt_int("steps", 0, 250000),
                    _opt_int("caloriesBurned", 0, 20000),
                    _opt_int("activeZoneMin", 0, 1440),
                    _opt_int("activeMinModVig", 0, 1440),
                    _opt_flt("distanceKm", 0, 300, 2),
                    _opt_int("foodKcal", 0, 20000),
                    _opt_flt("proteinG", 0, 1000, 1),
                    _opt_flt("carbsG", 0, 2000, 1),
                    _opt_flt("fatG", 0, 1000, 1),
                    _opt_flt("fiberG", 0, 300, 1),
                    _opt_flt("sugarG", 0, 1000, 1),
                    _opt_flt("sodiumMg", 0, 30000, 0),
                    _opt_int("waterMl", 0, 25000),
                    int(upd) if isinstance(upd, int) and upd >= 0 else 0,
                )
            )
        if h_rows:
            conn.executemany(
                """
                INSERT INTO health_daily_metrics (
                    metric_date, sleep_min, sleep_deep_min, sleep_rem_min, sleep_light_min,
                    sleep_awake_min, sleep_score, rhr_bpm, hrv_ms, spo2_pct, resp_rate, vo2_max,
                    weight_kg, body_fat_pct, steps, calories_burned, active_zone_min,
                    active_min_mod_vig, distance_km, food_kcal, protein_g, carbs_g,
                    fat_g, fiber_g, sugar_g, sodium_mg, water_ml, updated_at
                ) VALUES (
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
                )
                ON CONFLICT(metric_date) DO UPDATE SET
                    sleep_min = COALESCE(excluded.sleep_min, health_daily_metrics.sleep_min),
                    sleep_deep_min = COALESCE(excluded.sleep_deep_min, health_daily_metrics.sleep_deep_min),
                    sleep_rem_min = COALESCE(excluded.sleep_rem_min, health_daily_metrics.sleep_rem_min),
                    sleep_light_min = COALESCE(excluded.sleep_light_min, health_daily_metrics.sleep_light_min),
                    sleep_awake_min = COALESCE(excluded.sleep_awake_min, health_daily_metrics.sleep_awake_min),
                    sleep_score = COALESCE(excluded.sleep_score, health_daily_metrics.sleep_score),
                    rhr_bpm = COALESCE(excluded.rhr_bpm, health_daily_metrics.rhr_bpm),
                    hrv_ms = COALESCE(excluded.hrv_ms, health_daily_metrics.hrv_ms),
                    spo2_pct = COALESCE(excluded.spo2_pct, health_daily_metrics.spo2_pct),
                    resp_rate = COALESCE(excluded.resp_rate, health_daily_metrics.resp_rate),
                    vo2_max = COALESCE(excluded.vo2_max, health_daily_metrics.vo2_max),
                    weight_kg = COALESCE(excluded.weight_kg, health_daily_metrics.weight_kg),
                    body_fat_pct = COALESCE(excluded.body_fat_pct, health_daily_metrics.body_fat_pct),
                    steps = COALESCE(excluded.steps, health_daily_metrics.steps),
                    calories_burned = COALESCE(excluded.calories_burned, health_daily_metrics.calories_burned),
                    active_zone_min = COALESCE(excluded.active_zone_min, health_daily_metrics.active_zone_min),
                    active_min_mod_vig = COALESCE(excluded.active_min_mod_vig, health_daily_metrics.active_min_mod_vig),
                    distance_km = COALESCE(excluded.distance_km, health_daily_metrics.distance_km),
                    food_kcal = COALESCE(excluded.food_kcal, health_daily_metrics.food_kcal),
                    protein_g = COALESCE(excluded.protein_g, health_daily_metrics.protein_g),
                    carbs_g = COALESCE(excluded.carbs_g, health_daily_metrics.carbs_g),
                    fat_g = COALESCE(excluded.fat_g, health_daily_metrics.fat_g),
                    fiber_g = COALESCE(excluded.fiber_g, health_daily_metrics.fiber_g),
                    sugar_g = COALESCE(excluded.sugar_g, health_daily_metrics.sugar_g),
                    sodium_mg = COALESCE(excluded.sodium_mg, health_daily_metrics.sodium_mg),
                    water_ml = COALESCE(excluded.water_ml, health_daily_metrics.water_ml),
                    updated_at = MAX(excluded.updated_at, health_daily_metrics.updated_at)
                """,
                h_rows,
            )

    h_exercises = data.get("healthExercises", [])
    if isinstance(h_exercises, list):
        ex_rows = []
        now_ms = int(time.time() * 1000)
        for ex in h_exercises[:120]:
            if not isinstance(ex, dict):
                continue
            eid = str(ex.get("exerciseId", "")).strip()
            sdate = str(ex.get("startDate", "")).strip()
            if not ACTIVITY_ID_PATTERN.match(eid) or not ISO_DATE_PATTERN.match(sdate):
                continue
            name = str(ex.get("name", "Workout")).strip()[:100] or "Workout"
            etype = str(ex.get("exerciseType", "WORKOUT")).strip()[:40] or "WORKOUT"
            dur = ex.get("durationSec", 0)
            cals = ex.get("calories")
            dist = ex.get("distanceKm")
            stps = ex.get("steps")
            hr = ex.get("avgHr")
            azm = ex.get("activeZoneMin")
            ex_rows.append(
                (
                    eid,
                    sdate,
                    name,
                    etype,
                    max(0, int(dur)) if isinstance(dur, (int, float)) else 0,
                    int(cals) if isinstance(cals, (int, float)) and 0 <= cals <= 15000 else None,
                    round(float(dist), 2) if isinstance(dist, (int, float)) and 0 <= dist <= 300 else None,
                    int(stps) if isinstance(stps, (int, float)) and 0 <= stps <= 250000 else None,
                    round(float(hr), 1) if isinstance(hr, (int, float)) and 30 <= hr <= 240 else None,
                    int(azm) if isinstance(azm, (int, float)) and 0 <= azm <= 1440 else None,
                    now_ms,
                )
            )
        if ex_rows:
            conn.executemany(
                """
                INSERT INTO health_exercises (
                    exercise_id, start_date, name, exercise_type, duration_sec,
                    calories, distance_km, steps, avg_hr, active_zone_min, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(exercise_id) DO UPDATE SET
                    start_date = excluded.start_date,
                    name = excluded.name,
                    exercise_type = excluded.exercise_type,
                    duration_sec = excluded.duration_sec,
                    calories = excluded.calories,
                    distance_km = excluded.distance_km,
                    steps = excluded.steps,
                    avg_hr = excluded.avg_hr,
                    active_zone_min = excluded.active_zone_min,
                    updated_at = excluded.updated_at
                """,
                ex_rows,
            )

    h_nutr = data.get("healthNutritionLogs", [])
    if isinstance(h_nutr, list):
        n_rows = []
        now_ms = int(time.time() * 1000)
        for nl in h_nutr[:200]:
            if not isinstance(nl, dict):
                continue
            lid = str(nl.get("logId", "")).strip()
            ldate = str(nl.get("logDate", "")).strip()
            if not ACTIVITY_ID_PATTERN.match(lid) or not ISO_DATE_PATTERN.match(ldate):
                continue
            mtype = str(nl.get("mealType", "MEAL")).strip()[:32] or "MEAL"
            fname = str(nl.get("foodName", "Food item")).strip()[:120] or "Food item"
            cals = nl.get("calories")
            prot = nl.get("proteinG")
            carbs = nl.get("carbsG")
            fat = nl.get("fatG")
            fib = nl.get("fiberG")
            n_rows.append(
                (
                    lid,
                    ldate,
                    mtype,
                    fname,
                    int(cals) if isinstance(cals, (int, float)) and 0 <= cals <= 10000 else None,
                    round(float(prot), 1) if isinstance(prot, (int, float)) and 0 <= prot <= 500 else None,
                    round(float(carbs), 1) if isinstance(carbs, (int, float)) and 0 <= carbs <= 1000 else None,
                    round(float(fat), 1) if isinstance(fat, (int, float)) and 0 <= fat <= 500 else None,
                    round(float(fib), 1) if isinstance(fib, (int, float)) and 0 <= fib <= 200 else None,
                    now_ms,
                )
            )
        if n_rows:
            conn.executemany(
                """
                INSERT INTO health_nutrition_logs (
                    log_id, log_date, meal_type, food_name, calories,
                    protein_g, carbs_g, fat_g, fiber_g, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(log_id) DO UPDATE SET
                    log_date = excluded.log_date,
                    meal_type = excluded.meal_type,
                    food_name = excluded.food_name,
                    calories = excluded.calories,
                    protein_g = excluded.protein_g,
                    carbs_g = excluded.carbs_g,
                    fat_g = excluded.fat_g,
                    fiber_g = excluded.fiber_g,
                    updated_at = excluded.updated_at
                """,
                n_rows,
            )


def init_db() -> None:
    """Initialize SQLite schema and restore state from persistent storage snapshot."""
    db_dir = os.path.dirname(os.path.abspath(DB_PATH))
    if db_dir:
        os.makedirs(db_dir, exist_ok=True)
    with _db_lock:
        conn = sqlite3.connect(DB_PATH)
        try:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS exercise_logs (
                    item_id TEXT PRIMARY KEY,
                    completed INTEGER NOT NULL CHECK (completed IN (0, 1)),
                    updated_at INTEGER NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS day_notes (
                    day_id TEXT PRIMARY KEY,
                    note TEXT NOT NULL,
                    updated_at INTEGER NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS week_swaps (
                    week_id TEXT PRIMARY KEY,
                    day_order TEXT NOT NULL,
                    updated_at INTEGER NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS strava_auth (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    athlete_id TEXT NOT NULL,
                    athlete_name TEXT NOT NULL,
                    access_token TEXT NOT NULL,
                    refresh_token TEXT NOT NULL,
                    expires_at INTEGER NOT NULL,
                    last_synced_at INTEGER NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS strava_activities (
                    activity_id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    sport_type TEXT NOT NULL,
                    start_date TEXT NOT NULL,
                    distance_km REAL NOT NULL,
                    moving_time_sec INTEGER NOT NULL,
                    elev_gain_m REAL NOT NULL,
                    avg_hr REAL,
                    source TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS google_health_auth (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    access_token TEXT NOT NULL,
                    refresh_token TEXT NOT NULL,
                    expires_at INTEGER NOT NULL,
                    last_synced_at INTEGER NOT NULL,
                    granted_scope TEXT NOT NULL DEFAULT ''
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS health_daily_metrics (
                    metric_date TEXT PRIMARY KEY,
                    sleep_min INTEGER,
                    sleep_deep_min INTEGER,
                    sleep_rem_min INTEGER,
                    sleep_light_min INTEGER,
                    sleep_awake_min INTEGER,
                    sleep_score INTEGER,
                    rhr_bpm REAL,
                    hrv_ms REAL,
                    spo2_pct REAL,
                    resp_rate REAL,
                    vo2_max REAL,
                    weight_kg REAL,
                    body_fat_pct REAL,
                    steps INTEGER,
                    calories_burned INTEGER,
                    active_zone_min INTEGER,
                    active_min_mod_vig INTEGER,
                    distance_km REAL,
                    food_kcal INTEGER,
                    protein_g REAL,
                    carbs_g REAL,
                    fat_g REAL,
                    fiber_g REAL,
                    sugar_g REAL,
                    sodium_mg REAL,
                    water_ml INTEGER,
                    updated_at INTEGER NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS health_exercises (
                    exercise_id TEXT PRIMARY KEY,
                    start_date TEXT NOT NULL,
                    name TEXT NOT NULL,
                    exercise_type TEXT NOT NULL,
                    duration_sec INTEGER NOT NULL,
                    calories INTEGER,
                    distance_km REAL,
                    steps INTEGER,
                    avg_hr REAL,
                    active_zone_min INTEGER,
                    updated_at INTEGER NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS health_nutrition_logs (
                    log_id TEXT PRIMARY KEY,
                    log_date TEXT NOT NULL,
                    meal_type TEXT NOT NULL,
                    food_name TEXT NOT NULL,
                    calories INTEGER,
                    protein_g REAL,
                    carbs_g REAL,
                    fat_g REAL,
                    fiber_g REAL,
                    updated_at INTEGER NOT NULL
                )
                """
            )
            # Safe additive schema migrations for existing SQLite databases
            existing_auth_cols = {
                r[1] for r in conn.execute("PRAGMA table_info(google_health_auth)").fetchall()
            }
            if "granted_scope" not in existing_auth_cols:
                conn.execute(
                    "ALTER TABLE google_health_auth ADD COLUMN granted_scope TEXT NOT NULL DEFAULT ''"
                )
            existing_hm_cols = {
                r[1] for r in conn.execute("PRAGMA table_info(health_daily_metrics)").fetchall()
            }
            for col_name, col_type in (
                ("sleep_deep_min", "INTEGER"),
                ("sleep_rem_min", "INTEGER"),
                ("sleep_light_min", "INTEGER"),
                ("sleep_awake_min", "INTEGER"),
                ("sleep_score", "INTEGER"),
                ("hrv_ms", "REAL"),
                ("spo2_pct", "REAL"),
                ("resp_rate", "REAL"),
                ("vo2_max", "REAL"),
                ("body_fat_pct", "REAL"),
                ("calories_burned", "INTEGER"),
                ("active_zone_min", "INTEGER"),
                ("active_min_mod_vig", "INTEGER"),
                ("distance_km", "REAL"),
                ("food_kcal", "INTEGER"),
                ("protein_g", "REAL"),
                ("carbs_g", "REAL"),
                ("fat_g", "REAL"),
                ("fiber_g", "REAL"),
                ("sugar_g", "REAL"),
                ("sodium_mg", "REAL"),
                ("water_ml", "INTEGER"),
            ):
                if col_name not in existing_hm_cols:
                    conn.execute(
                        f"ALTER TABLE health_daily_metrics ADD COLUMN {col_name} {col_type}"
                    )
            _restore_from_snapshot(conn)
            conn.commit()
        finally:
            conn.close()


def create_session_token() -> tuple[str, str]:
    """Generate a cryptographically signed session token and matching CSRF token."""
    session_id = secrets.token_urlsafe(32)
    issued_at = str(int(time.time()))
    payload = f"{session_id}.{issued_at}"
    sig = hmac.new(SECRET_KEY, payload.encode("utf-8"), hashlib.sha256).hexdigest()
    signed_session = f"{payload}.{sig}"
    csrf_token = hmac.new(
        SECRET_KEY, f"csrf:{signed_session}".encode("utf-8"), hashlib.sha256
    ).hexdigest()
    return signed_session, csrf_token


def verify_session_token(signed_session: str) -> tuple[bool, str]:
    """Verify session signature and expiration, returning (is_valid, csrf_token)."""
    if not signed_session or signed_session.count(".") != 2:
        return False, ""
    parts = signed_session.split(".")
    session_id, issued_at_str, sig = parts[0], parts[1], parts[2]
    if not session_id or not issued_at_str.isdigit():
        return False, ""
    issued_at = int(issued_at_str)
    now = int(time.time())
    if now - issued_at > SESSION_TTL_SECONDS or issued_at > now + 60:
        return False, ""
    payload = f"{session_id}.{issued_at_str}"
    expected_sig = hmac.new(
        SECRET_KEY, payload.encode("utf-8"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        return False, ""
    csrf_token = hmac.new(
        SECRET_KEY, f"csrf:{signed_session}".encode("utf-8"), hashlib.sha256
    ).hexdigest()
    return True, csrf_token


def create_oauth_state(signed_session: str, purpose: str = "strava_oauth") -> str:
    """Create a short-lived HMAC-signed OAuth state token bound to the user session."""
    nonce = secrets.token_urlsafe(16)
    ts = str(int(time.time()))
    payload = f"{nonce}.{ts}"
    sig = hmac.new(
        SECRET_KEY,
        f"{purpose}:{signed_session}:{payload}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"{payload}.{sig}"


def verify_oauth_state(
    signed_session: str, state_token: str, purpose: str = "strava_oauth"
) -> bool:
    """Verify OAuth state signature and 10-minute expiration."""
    if not state_token or state_token.count(".") != 2:
        return False
    nonce, ts_str, sig = state_token.split(".")
    if not nonce or not ts_str.isdigit():
        return False
    now = int(time.time())
    ts = int(ts_str)
    if now - ts > STRAVA_OAUTH_TTL_SEC or ts > now + 60:
        return False
    expected = hmac.new(
        SECRET_KEY,
        f"{purpose}:{signed_session}:{nonce}.{ts_str}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(sig, expected)


def _create_tls_context() -> ssl.SSLContext:
    """Create a strict TLS 1.2+ SSLContext with fallback to OS CA bundles (macOS Python.org fix)."""
    ctx = ssl.create_default_context()
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    if ctx.cert_store_stats().get("x509_ca", 0) == 0:
        candidates = []
        try:
            import certifi  # type: ignore
            candidates.append(certifi.where())
        except ImportError:
            pass
        candidates.extend(
            [
                "/etc/ssl/cert.pem",
                "/etc/ssl/certs/ca-certificates.crt",
                "/opt/homebrew/etc/openssl@3/cert.pem",
            ]
        )
        for ca_path in candidates:
            if ca_path and os.path.isfile(ca_path):
                ctx.load_verify_locations(cafile=ca_path)
                break
    return ctx


def _google_https_json(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    form_data: dict[str, str] | None = None,
    json_body: dict | None = None,
) -> dict | list:
    """Perform a TLS 1.2+ verified HTTPS JSON call to Google OAuth2 / Google Health API."""
    if not url.startswith(GOOGLE_ALLOWED_URL_PREFIXES):
        raise ValueError("Refusing non-Google HTTPS endpoint")
    req_headers = {"Accept": "application/json", "User-Agent": "TargetHalfMarathon/1.0"}
    if headers:
        req_headers.update(headers)
    body_bytes = None
    if form_data is not None:
        body_bytes = urlencode(form_data).encode("utf-8")
        req_headers["Content-Type"] = "application/x-www-form-urlencoded"
    elif json_body is not None:
        body_bytes = json.dumps(json_body).encode("utf-8")
        req_headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=body_bytes, headers=req_headers, method=method)
    ctx = _create_tls_context()
    with urllib.request.urlopen(req, timeout=15, context=ctx) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _parse_iso_timestamp_sec(ts_str: str) -> float | None:
    """Parse RFC 3339 timestamp string into epoch seconds."""
    if not ts_str or not isinstance(ts_str, str):
        return None
    cleaned = ts_str.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    try:
        return datetime.datetime.fromisoformat(cleaned).timestamp()
    except ValueError:
        return None


def _to_float(val: object) -> float | None:
    """Safely parse int, float, or protobuf numeric string into a finite float."""
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val) if math.isfinite(float(val)) else None
    if isinstance(val, str):
        s = val.strip()
        if not s:
            return None
        try:
            f = float(s)
            return f if math.isfinite(f) else None
        except ValueError:
            return None
    return None


def _to_int(val: object) -> int | None:
    """Safely parse int, float, or protobuf numeric string into an int."""
    f = _to_float(val)
    return int(round(f)) if f is not None else None


def _parse_duration_sec(val: object) -> int | None:
    """Parse protobuf duration strings like '3658s' or '-14400s' into integer seconds."""
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return int(round(float(val))) if math.isfinite(float(val)) else None
    if isinstance(val, str):
        s = val.strip()
        if s.endswith("s"):
            s = s[:-1]
        f = _to_float(s)
        return int(round(f)) if f is not None else None
    return None


def _extract_local_date(ts_str: object, offset_str: object = None) -> str | None:
    """Convert RFC 3339 timestamp + optional protobuf utcOffset ('19800s') into local YYYY-MM-DD."""
    if not isinstance(ts_str, str) or not ts_str.strip():
        return None
    epoch = _parse_iso_timestamp_sec(ts_str)
    if epoch is None:
        return _extract_civil_date(ts_str)
    offset_sec = _parse_duration_sec(offset_str)
    if offset_sec is None:
        offset_sec = 0
    if -50400 <= offset_sec <= 50400:
        tz = datetime.timezone(datetime.timedelta(seconds=offset_sec))
        return datetime.datetime.fromtimestamp(epoch, tz=tz).strftime("%Y-%m-%d")
    return datetime.datetime.fromtimestamp(epoch, tz=datetime.timezone.utc).strftime("%Y-%m-%d")


def _stable_point_id(name_or_seed: str, prefix: str) -> str:
    """Extract a safe short ID from a Google Health dataPoint resource name or hash fallback."""
    if name_or_seed and "/" in name_or_seed:
        tail = name_or_seed.rsplit("/", 1)[-1].strip()
        if ACTIVITY_ID_PATTERN.match(tail):
            return f"{prefix}-{tail}"[:64]
    digest = hashlib.sha256(name_or_seed.encode("utf-8")).hexdigest()[:16]
    return f"{prefix}-{digest}"


def _extract_civil_date(obj: object) -> str | None:
    """Extract YYYY-MM-DD from CivilDateTime dict or RFC 3339 string."""
    if isinstance(obj, str) and len(obj) >= 10 and ISO_DATE_PATTERN.match(obj[:10]):
        return obj[:10]
    if isinstance(obj, dict):
        y, m, d = obj.get("year"), obj.get("month"), obj.get("day")
        if all(isinstance(v, int) and not isinstance(v, bool) for v in (y, m, d)):
            return f"{y:04d}-{m:02d}-{d:02d}"
        for k in ("civilTime", "civilStartTime", "civilEndTime", "date", "sampleTime", "endTime", "startTime", "time", "end", "start"):
            if k in obj:
                found = _extract_civil_date(obj[k])
                if found:
                    return found
    return None


def _strava_https_json(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    form_data: dict[str, str] | None = None,
) -> dict | list:
    """Perform a TLS 1.2+ verified HTTPS JSON call to Strava's official API."""
    if not url.startswith("https://www.strava.com/"):
        raise ValueError("Refusing non-Strava HTTPS endpoint")
    req_headers = {"Accept": "application/json", "User-Agent": "TargetHalfMarathon/1.0"}
    if headers:
        req_headers.update(headers)
    body_bytes = None
    if form_data is not None:
        body_bytes = urlencode(form_data).encode("utf-8")
        req_headers["Content-Type"] = "application/x-www-form-urlencoded"
    req = urllib.request.Request(url, data=body_bytes, headers=req_headers, method=method)
    ctx = _create_tls_context()
    with urllib.request.urlopen(req, timeout=15, context=ctx) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _parse_strava_date(raw_date: str) -> str | None:
    """Parse common Strava ISO or CSV export date strings into YYYY-MM-DD."""
    cleaned = (raw_date or "").strip()
    if not cleaned:
        return None
    if len(cleaned) >= 10 and ISO_DATE_PATTERN.match(cleaned[:10]):
        return cleaned[:10]
    formats = (
        "%b %d, %Y, %I:%M:%S %p",
        "%b %d, %Y %I:%M:%S %p",
        "%b %d, %Y, %H:%M:%S",
        "%d %b %Y, %H:%M:%S",
        "%Y/%m/%d %H:%M:%S",
        "%m/%d/%Y",
    )
    for fmt in formats:
        try:
            dt = datetime.datetime.strptime(cleaned, fmt)
            return dt.strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _parse_strava_csv_runs(csv_text: str) -> list[tuple]:
    """Parse running activities from Strava's official activities.csv export."""
    reader = csv.DictReader(io.StringIO(csv_text))
    if not reader.fieldnames:
        return []

    rows = []
    for idx, row in enumerate(reader):
        if idx >= 5000:
            break
        sport = (
            row.get("Activity Type")
            or row.get("Sport Type")
            or row.get("Type")
            or ""
        ).strip()
        if sport.lower() not in STRAVA_RUN_SPORTS:
            continue

        iso_date = _parse_strava_date(row.get("Activity Date") or row.get("Start Date") or "")
        if not iso_date:
            continue

        raw_dist = (row.get("Distance") or "").replace(",", "").strip()
        try:
            dist_val = float(raw_dist)
        except ValueError:
            continue
        if not math.isfinite(dist_val) or dist_val <= 0:
            continue
        # Strava CSV exports Distance in km (typically < 100), whereas API meters are > 200
        dist_km = dist_val / 1000.0 if dist_val > 250 else dist_val
        if dist_km <= 0 or dist_km > 250:
            continue

        raw_time = (row.get("Moving Time") or row.get("Elapsed Time") or "0").replace(",", "").strip()
        try:
            moving_sec = max(0, int(float(raw_time)))
        except ValueError:
            moving_sec = 0

        raw_elev = (row.get("Elevation Gain") or "0").replace(",", "").strip()
        try:
            elev_m = max(0.0, round(float(raw_elev), 1))
        except ValueError:
            elev_m = 0.0

        raw_hr = (row.get("Average Heart Rate") or "").replace(",", "").strip()
        avg_hr = None
        if raw_hr:
            try:
                hr_val = float(raw_hr)
                if 30 <= hr_val <= 240:
                    avg_hr = round(hr_val, 1)
            except ValueError:
                pass

        raw_id = (row.get("Activity ID") or "").strip()
        if raw_id and ACTIVITY_ID_PATTERN.match(raw_id):
            activity_id = raw_id
        else:
            digest = hashlib.sha256(
                f"{iso_date}:{round(dist_km, 2)}:{moving_sec}".encode("utf-8")
            ).hexdigest()[:16]
            activity_id = f"csv-{digest}"

        name = (row.get("Activity Name") or "Strava Run").strip()[:120] or "Strava Run"
        rows.append(
            (
                activity_id,
                name,
                sport[:32],
                iso_date,
                round(dist_km, 2),
                moving_sec,
                elev_m,
                avg_hr,
                "csv",
            )
        )
    return rows


def check_rate_limit(client_ip: str) -> bool:
    """Return True if request is within rate limit, False otherwise."""
    now = time.monotonic()
    with _rate_limit_lock:
        dq = _rate_limit_store[client_ip]
        while dq and now - dq[0] > RATE_LIMIT_WINDOW_SEC:
            dq.popleft()
        if len(dq) >= RATE_LIMIT_MAX_REQUESTS:
            return False
        dq.append(now)
        return True


class TrackerRequestHandler(BaseHTTPRequestHandler):
    """HTTP Request Handler with strict security headers, CSRF, and input validation."""

    server_version = "MarathonTracker/1.0"
    sys_version = ""

    def log_message(self, fmt: str, *args) -> None:
        """Log requests without leaking sensitive query parameters (e.g., OAuth code/state)."""
        safe_args = tuple(
            re.sub(r"\?[^ ]+", "?<redacted>", a) if isinstance(a, str) else a
            for a in args
        )
        logger.info("%s - %s", self.address_string(), fmt % safe_args)

    def _is_https(self) -> bool:
        proto = self.headers.get("X-Forwarded-Proto", "").lower()
        return proto == "https"

    def _get_session_cookie_name(self) -> str:
        # Use __Host- prefix when served over HTTPS (e.g., Cloud Run), fallback for local HTTP testing
        return "__Host-mt_session" if self._is_https() else "mt_session"

    def _get_or_create_session(self) -> tuple[str, str, bool]:
        """Return (signed_session, csrf_token, is_new)."""
        cookie_header = self.headers.get("Cookie", "")
        if cookie_header:
            c = cookies.SimpleCookie()
            try:
                c.load(cookie_header)
                for name in ("__Host-mt_session", "mt_session"):
                    if name in c:
                        val = c[name].value
                        valid, csrf_token = verify_session_token(val)
                        if valid:
                            return val, csrf_token, False
            except cookies.CookieError:
                pass
        signed_session, csrf_token = create_session_token()
        return signed_session, csrf_token, True

    def _send_security_headers(self, is_api: bool = False) -> None:
        """Apply mandatory security headers (CSP, nosniff, DENY framing, Permissions-Policy)."""
        csp = (
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self'; "
            "img-src 'self' data:; "
            "font-src 'self'; "
            "connect-src 'self'; "
            "object-src 'none'; "
            "frame-ancestors 'none'; "
            "base-uri 'self'; "
            "form-action 'self'"
        )
        self.send_header("Content-Security-Policy", csp)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header(
            "Permissions-Policy",
            "camera=(), microphone=(), geolocation=(), payment=()",
        )
        if is_api:
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        else:
            self.send_header("Cache-Control", "no-cache")

    def _set_session_cookie(self, signed_session: str) -> None:
        cookie_name = self._get_session_cookie_name()
        attrs = [
            f"{cookie_name}={signed_session}",
            "Path=/",
            "HttpOnly",
            "SameSite=Lax",
            f"Max-Age={SESSION_TTL_SECONDS}",
        ]
        if self._is_https():
            attrs.append("Secure")
        self.send_header("Set-Cookie", "; ".join(attrs))

    def _send_json(
        self,
        status_code: int,
        payload: dict,
        signed_session: str | None = None,
        is_new_session: bool = False,
    ) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self._send_security_headers(is_api=True)
        if is_new_session and signed_session:
            self._set_session_cookie(signed_session)
        self.end_headers()
        self.wfile.write(body)

    def _validate_csrf(self, expected_csrf: str) -> bool:
        provided_csrf = self.headers.get("X-CSRF-Token", "")
        if not provided_csrf or not expected_csrf:
            return False
        return hmac.compare_digest(provided_csrf, expected_csrf)

    def _get_safe_base_url(self) -> str:
        """Return a validated base URL for OAuth callbacks (prevents Host header injection)."""
        env_base = os.environ.get("APP_BASE_URL", "").strip().rstrip("/")
        if env_base.startswith(("https://", "http://127.0.0.1", "http://localhost")):
            return env_base
        host = (self.headers.get("Host") or "127.0.0.1:8080").strip().lower()
        if not ALLOWED_HOST_PATTERN.match(host):
            host = "127.0.0.1:8080"
        scheme = "https" if self._is_https() or host.endswith(".run.app") else "http"
        return f"{scheme}://{host}"

    def _send_redirect(
        self,
        location: str,
        signed_session: str | None = None,
        is_new_session: bool = False,
    ) -> None:
        self.send_response(302)
        self.send_header("Location", location)
        self.send_header("Content-Length", "0")
        self._send_security_headers(is_api=True)
        if is_new_session and signed_session:
            self._set_session_cookie(signed_session)
        self.end_headers()

    def _get_strava_status_payload(self) -> dict:
        client_id, client_secret = get_strava_config()
        configured = bool(client_id and client_secret)
        base_url = self._get_safe_base_url()
        callback_host = urlparse(base_url).hostname or "127.0.0.1"
        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                cur = conn.cursor()
                cur.execute(
                    "SELECT athlete_name, last_synced_at FROM strava_auth WHERE id = 1"
                )
                row = cur.fetchone()
                state_data = _read_state_from_conn(conn)
            finally:
                conn.close()
        return {
            "configured": configured,
            "connected": bool(row),
            "athleteName": str(row[0]) if row else "",
            "lastSyncedAt": int(row[1]) if row else 0,
            "callbackDomain": callback_host,
            "activities": state_data.get("stravaActivities", []),
        }

    def _refresh_strava_token_if_needed(self, conn: sqlite3.Connection) -> str | None:
        """Return a valid Strava access token, refreshing server-side if near expiry."""
        client_id, client_secret = get_strava_config()
        if not client_id or not client_secret:
            return None
        cur = conn.cursor()
        cur.execute(
            "SELECT access_token, refresh_token, expires_at FROM strava_auth WHERE id = 1"
        )
        row = cur.fetchone()
        if not row:
            return None
        access_token, refresh_token, expires_at = str(row[0]), str(row[1]), int(row[2])
        if expires_at > int(time.time()) + 120:
            return access_token

        token_resp = _strava_https_json(
            "https://www.strava.com/oauth/token",
            method="POST",
            form_data={
                "client_id": client_id,
                "client_secret": client_secret,
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
            },
        )
        if not isinstance(token_resp, dict) or not token_resp.get("access_token"):
            raise RuntimeError("Strava token refresh failed")
        new_access = str(token_resp["access_token"])
        new_refresh = str(token_resp.get("refresh_token", refresh_token))
        new_expires = int(token_resp.get("expires_at", int(time.time()) + 18000))
        conn.execute(
            """
            UPDATE strava_auth
            SET access_token = ?, refresh_token = ?, expires_at = ?
            WHERE id = 1
            """,
            (new_access, new_refresh, new_expires),
        )
        conn.commit()
        return new_access

    def _sync_strava_activities_server_side(self) -> tuple[int, list[dict], int]:
        """Fetch running activities from Strava API v3 and upsert into SQLite."""
        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                access_token = self._refresh_strava_token_if_needed(conn)
            finally:
                conn.close()
        if not access_token:
            raise PermissionError("Strava account is not connected")

        query = urlencode({"after": str(STRAVA_FETCH_AFTER_EPOCH), "per_page": "200"})
        raw_items = _strava_https_json(
            f"https://www.strava.com/api/v3/athlete/activities?{query}",
            method="GET",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if not isinstance(raw_items, list):
            raise RuntimeError("Unexpected Strava activities response")

        rows = []
        for item in raw_items[:500]:
            if not isinstance(item, dict):
                continue
            sport = str(item.get("sport_type") or item.get("type") or "").strip()
            if sport.lower() not in STRAVA_RUN_SPORTS:
                continue
            aid = str(item.get("id", "")).strip()
            if not ACTIVITY_ID_PATTERN.match(aid):
                continue
            start_local = str(item.get("start_date_local") or item.get("start_date") or "")
            iso_date = start_local[:10]
            if not ISO_DATE_PATTERN.match(iso_date):
                continue
            dist_m = item.get("distance", 0)
            if not isinstance(dist_m, (int, float)) or not math.isfinite(dist_m) or dist_m <= 0:
                continue
            dist_km = round(float(dist_m) / 1000.0, 2)
            if dist_km <= 0 or dist_km > 250:
                continue
            mtime = item.get("moving_time", 0)
            moving_sec = max(0, int(mtime)) if isinstance(mtime, (int, float)) else 0
            elev = item.get("total_elevation_gain", 0)
            elev_m = max(0.0, round(float(elev), 1)) if isinstance(elev, (int, float)) else 0.0
            hr = item.get("average_heartrate")
            avg_hr = (
                round(float(hr), 1)
                if isinstance(hr, (int, float)) and 30 <= float(hr) <= 240
                else None
            )
            name = str(item.get("name", "Strava Run")).strip()[:120] or "Strava Run"
            rows.append((aid, name, sport[:32], iso_date, dist_km, moving_sec, elev_m, avg_hr, "oauth"))

        now_ms = int(time.time() * 1000)
        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                if rows:
                    conn.executemany(
                        """
                        INSERT INTO strava_activities (
                            activity_id, name, sport_type, start_date, distance_km,
                            moving_time_sec, elev_gain_m, avg_hr, source
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(activity_id) DO UPDATE SET
                            name = excluded.name,
                            sport_type = excluded.sport_type,
                            start_date = excluded.start_date,
                            distance_km = excluded.distance_km,
                            moving_time_sec = excluded.moving_time_sec,
                            elev_gain_m = excluded.elev_gain_m,
                            avg_hr = excluded.avg_hr,
                            source = excluded.source
                        """,
                        rows,
                    )
                conn.execute(
                    "UPDATE strava_auth SET last_synced_at = ? WHERE id = 1",
                    (now_ms,),
                )
                conn.commit()
                _save_snapshot(conn)
                activities = _read_state_from_conn(conn).get("stravaActivities", [])
            finally:
                conn.close()
        return len(rows), activities, now_ms

    def _handle_strava_connect(self, signed_session: str, is_new_session: bool) -> None:
        client_id, client_secret = get_strava_config()
        if not client_id or not client_secret:
            self._send_redirect("/?strava=not_configured", signed_session, is_new_session)
            return
        redirect_uri = f"{self._get_safe_base_url()}/api/strava/callback"
        oauth_state = create_oauth_state(signed_session)
        params = urlencode(
            {
                "client_id": client_id,
                "response_type": "code",
                "redirect_uri": redirect_uri,
                "approval_prompt": "auto",
                "scope": "activity:read_all",
                "state": oauth_state,
            }
        )
        self._send_redirect(
            f"https://www.strava.com/oauth/authorize?{params}",
            signed_session=signed_session,
            is_new_session=is_new_session,
        )

    def _handle_strava_callback(self, query_str: str, signed_session: str) -> None:
        params = parse_qs(query_str)
        if params.get("error"):
            self._send_redirect("/?strava=denied")
            return
        code = (params.get("code") or [""])[0].strip()
        state_param = (params.get("state") or [""])[0].strip()
        if not code or not verify_oauth_state(signed_session, state_param):
            self._send_redirect("/?strava=invalid_state")
            return

        client_id, client_secret = get_strava_config()
        if not client_id or not client_secret:
            self._send_redirect("/?strava=not_configured")
            return

        try:
            token_resp = _strava_https_json(
                "https://www.strava.com/oauth/token",
                method="POST",
                form_data={
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "code": code,
                    "grant_type": "authorization_code",
                },
            )
            if not isinstance(token_resp, dict) or not token_resp.get("access_token"):
                self._send_redirect("/?strava=error")
                return

            athlete = token_resp.get("athlete") or {}
            athlete_id = str(athlete.get("id", "athlete"))[:32]
            # Minimize PII: store first name only
            first_name = str(athlete.get("firstname", "Runner")).strip()[:40] or "Runner"
            access_token = str(token_resp["access_token"])
            refresh_token = str(token_resp.get("refresh_token", ""))
            expires_at = int(token_resp.get("expires_at", int(time.time()) + 18000))
            now_ms = int(time.time() * 1000)

            with _db_lock:
                conn = sqlite3.connect(DB_PATH)
                try:
                    conn.execute(
                        """
                        INSERT INTO strava_auth (
                            id, athlete_id, athlete_name, access_token,
                            refresh_token, expires_at, last_synced_at
                        ) VALUES (1, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                            athlete_id = excluded.athlete_id,
                            athlete_name = excluded.athlete_name,
                            access_token = excluded.access_token,
                            refresh_token = excluded.refresh_token,
                            expires_at = excluded.expires_at,
                            last_synced_at = excluded.last_synced_at
                        """,
                        (athlete_id, first_name, access_token, refresh_token, expires_at, now_ms),
                    )
                    conn.commit()
                finally:
                    conn.close()

            # Immediately pull runs after connecting
            self._sync_strava_activities_server_side()
            self._send_redirect("/?strava=connected")
        except (urllib.error.URLError, OSError, ValueError, RuntimeError, sqlite3.Error):
            logger.exception("Strava OAuth callback exchange failed")
            self._send_redirect("/?strava=error")

    def _handle_strava_sync(self) -> None:
        try:
            count, activities, synced_at = self._sync_strava_activities_server_side()
            self._send_json(
                200,
                {
                    "ok": True,
                    "syncedCount": count,
                    "lastSyncedAt": synced_at,
                    "activities": activities,
                },
            )
        except PermissionError:
            self._send_json(400, {"error": "Connect your Strava account first."})
        except (urllib.error.URLError, OSError, ValueError, RuntimeError):
            logger.exception("Strava API sync failed")
            self._send_json(502, {"error": "Could not reach Strava API. Please try again."})

    def _handle_strava_import_csv(self, data: dict) -> None:
        csv_text = data.get("csvText")
        if not isinstance(csv_text, str) or not csv_text.strip():
            self._send_json(400, {"error": "CSV file content is required."})
            return
        rows = _parse_strava_csv_runs(csv_text)
        if not rows:
            self._send_json(
                400,
                {"error": "No valid running activities found in that CSV file."},
            )
            return
        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                conn.executemany(
                    """
                    INSERT INTO strava_activities (
                        activity_id, name, sport_type, start_date, distance_km,
                        moving_time_sec, elev_gain_m, avg_hr, source
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(activity_id) DO UPDATE SET
                        name = excluded.name,
                        sport_type = excluded.sport_type,
                        start_date = excluded.start_date,
                        distance_km = excluded.distance_km,
                        moving_time_sec = excluded.moving_time_sec,
                        elev_gain_m = excluded.elev_gain_m,
                        avg_hr = excluded.avg_hr,
                        source = excluded.source
                    """,
                    rows,
                )
                conn.commit()
                _save_snapshot(conn)
                activities = _read_state_from_conn(conn).get("stravaActivities", [])
            finally:
                conn.close()
        self._send_json(
            200,
            {"ok": True, "importedCount": len(rows), "activities": activities},
        )

    def _handle_strava_disconnect(self, data: dict) -> None:
        clear_activities = bool(data.get("clearActivities", False))
        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                conn.execute("DELETE FROM strava_auth")
                if clear_activities:
                    conn.execute("DELETE FROM strava_activities")
                conn.commit()
                _save_snapshot(conn)
                activities = _read_state_from_conn(conn).get("stravaActivities", [])
            finally:
                conn.close()
        self._send_json(200, {"ok": True, "activities": activities})

    # =========================================================================
    # Google Health API (Fitbit / Pixel Watch) OAuth 2.0 BFF & Data Sync
    # =========================================================================
    def _get_google_health_status_payload(self) -> dict:
        client_id, client_secret = get_google_health_config()
        configured = bool(client_id and client_secret)
        redirect_uri = f"{self._get_safe_base_url()}/api/google-health/callback"
        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                cur = conn.cursor()
                cur.execute("SELECT last_synced_at, granted_scope FROM google_health_auth WHERE id = 1")
                row = cur.fetchone()
                state_data = _read_state_from_conn(conn)
            finally:
                conn.close()
        granted_scope = str(row[1]) if row and row[1] else ""
        has_nutrition_scope = GOOGLE_HEALTH_NUTRITION_SCOPE in granted_scope
        return {
            "configured": configured,
            "connected": bool(row),
            "lastSyncedAt": int(row[0]) if row else 0,
            "hasNutritionScope": has_nutrition_scope,
            "nutritionScope": GOOGLE_HEALTH_NUTRITION_SCOPE,
            "redirectUri": redirect_uri,
            "metrics": state_data.get("healthMetrics", []),
            "exercises": state_data.get("healthExercises", []),
            "nutritionLogs": state_data.get("healthNutritionLogs", []),
        }

    def _refresh_google_health_token_if_needed(self, conn: sqlite3.Connection) -> str | None:
        client_id, client_secret = get_google_health_config()
        if not client_id or not client_secret:
            return None
        cur = conn.cursor()
        cur.execute(
            "SELECT access_token, refresh_token, expires_at FROM google_health_auth WHERE id = 1"
        )
        row = cur.fetchone()
        if not row:
            return None
        access_token, refresh_token, expires_at = str(row[0]), str(row[1]), int(row[2])
        if expires_at > int(time.time()) + 120:
            return access_token
        if not refresh_token:
            raise PermissionError("Google Health refresh token missing; please reconnect.")

        token_resp = _google_https_json(
            "https://oauth2.googleapis.com/token",
            method="POST",
            form_data={
                "client_id": client_id,
                "client_secret": client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
        )
        if not isinstance(token_resp, dict) or not token_resp.get("access_token"):
            raise RuntimeError("Google Health token refresh failed")
        new_access = str(token_resp["access_token"])
        new_refresh = str(token_resp.get("refresh_token", refresh_token))
        expires_in = int(token_resp.get("expires_in", 3600))
        new_expires = int(time.time()) + expires_in
        conn.execute(
            """
            UPDATE google_health_auth
            SET access_token = ?, refresh_token = ?, expires_at = ?
            WHERE id = 1
            """,
            (new_access, new_refresh, new_expires),
        )
        conn.commit()
        return new_access

    def _sync_google_health_metrics_server_side(
        self,
        req_start_date: str | None = None,
        req_end_date: str | None = None,
    ) -> tuple[int, dict, int, list[str]]:
        """Pull all available Fitbit / Google Health API v4 metrics (sleep stages, vitals, body comp, activity, exercises, nutrition & hydration)."""
        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                access_token = self._refresh_google_health_token_if_needed(conn)
            finally:
                conn.close()
        if not access_token:
            raise PermissionError("Google Health account is not connected")

        headers = {"Authorization": f"Bearer {access_token}"}
        api_base = "https://health.googleapis.com/v4/users/me/dataTypes"
        today = datetime.date.today()
        # Default window: 30 days back (or Dec 1, 2026) through tomorrow (closed-open civil range)
        default_start = min(datetime.date(2026, 12, 1), today - datetime.timedelta(days=30))
        start_date = default_start
        end_date = today + datetime.timedelta(days=1)
        if req_start_date and ISO_DATE_PATTERN.match(req_start_date):
            try:
                parsed_start = datetime.date.fromisoformat(req_start_date)
                if parsed_start <= today:
                    start_date = parsed_start
            except ValueError:
                pass
        if req_end_date and ISO_DATE_PATTERN.match(req_end_date):
            try:
                parsed_end = datetime.date.fromisoformat(req_end_date)
                end_date = min(today + datetime.timedelta(days=1), parsed_end + datetime.timedelta(days=1))
            except ValueError:
                pass
        if end_date <= start_date:
            end_date = start_date + datetime.timedelta(days=1)
        # Clamp per-sync window to 60 days to keep concurrent API calls fast and bounded
        if (end_date - start_date).days > 60:
            start_date = end_date - datetime.timedelta(days=60)

        daily: dict[str, dict] = {}
        warnings: list[str] = []
        exercise_rows: list[tuple] = []
        nutrition_rows: list[tuple] = []

        def add_warning(tag: str) -> None:
            if tag not in warnings:
                warnings.append(tag)

        def ensure_day(iso_d: str) -> dict:
            if iso_d not in daily:
                daily[iso_d] = {
                    "sleepMin": None,
                    "sleepDeepMin": None,
                    "sleepRemMin": None,
                    "sleepLightMin": None,
                    "sleepAwakeMin": None,
                    "sleepScore": None,
                    "rhrBpm": None,
                    "hrvMs": None,
                    "spo2Pct": None,
                    "respRate": None,
                    "vo2Max": None,
                    "weightKg": None,
                    "bodyFatPct": None,
                    "steps": None,
                    "caloriesBurned": None,
                    "activeZoneMin": None,
                    "activeMinModVig": None,
                    "distanceKm": None,
                    "foodKcal": None,
                    "proteinG": None,
                    "carbsG": None,
                    "fatG": None,
                    "fiberG": None,
                    "sugarG": None,
                    "sodiumMg": None,
                    "waterMl": None,
                }
            return daily[iso_d]

        def _fetch_rollup_chunk(dt_slug: str, c_start: datetime.date, c_end: datetime.date) -> list[dict]:
            chunk_range = {
                "start": {"date": {"year": c_start.year, "month": c_start.month, "day": c_start.day}},
                "end": {"date": {"year": c_end.year, "month": c_end.month, "day": c_end.day}},
            }
            resp = _google_https_json(
                f"{api_base}/{dt_slug}/dataPoints:dailyRollUp",
                method="POST",
                headers=headers,
                json_body={"range": chunk_range, "pageSize": 20},
            )
            if isinstance(resp, dict):
                pts = (
                    resp.get("rollupDataPoints")
                    or resp.get("dailyRollupDataPoints")
                    or resp.get("dataPoints")
                    or []
                )
                if isinstance(pts, list):
                    return pts
            return []

        def _fetch_rollup_all(dt_slug: str) -> list[dict]:
            all_pts: list[dict] = []
            cur_start = start_date
            while cur_start < end_date:
                cur_end = min(end_date, cur_start + datetime.timedelta(days=10))
                all_pts.extend(_fetch_rollup_chunk(dt_slug, cur_start, cur_end))
                cur_start = cur_end
            return all_pts

        # Prefetch all Google Health v4 endpoints concurrently (~5-8s instead of ~55s sequentially)
        prefetch_tasks: dict[str, object] = {
            "rollup:steps": lambda: _fetch_rollup_all("steps"),
            "rollup:total-calories": lambda: _fetch_rollup_all("total-calories"),
            "rollup:active-zone-minutes": lambda: _fetch_rollup_all("active-zone-minutes"),
            "rollup:active-minutes": lambda: _fetch_rollup_all("active-minutes"),
            "rollup:distance": lambda: _fetch_rollup_all("distance"),
            "get:sleep": lambda: _google_https_json(f"{api_base}/sleep/dataPoints?pageSize=60", method="GET", headers=headers),
            "get:rhr": lambda: _google_https_json(f"{api_base}/daily-resting-heart-rate/dataPoints?pageSize=60", method="GET", headers=headers),
            "get:hrv": lambda: _google_https_json(f"{api_base}/daily-heart-rate-variability/dataPoints?pageSize=60", method="GET", headers=headers),
            "get:spo2": lambda: _google_https_json(f"{api_base}/daily-oxygen-saturation/dataPoints?pageSize=60", method="GET", headers=headers),
            "get:resp-rate": lambda: _google_https_json(f"{api_base}/daily-respiratory-rate/dataPoints?pageSize=60", method="GET", headers=headers),
            "get:vo2-max": lambda: _google_https_json(f"{api_base}/vo2-max/dataPoints?pageSize=30", method="GET", headers=headers),
            "get:weight": lambda: _google_https_json(f"{api_base}/weight/dataPoints?pageSize=50", method="GET", headers=headers),
            "get:body-fat": lambda: _google_https_json(f"{api_base}/body-fat/dataPoints?pageSize=30", method="GET", headers=headers),
            "get:exercise": lambda: _google_https_json(f"{api_base}/exercise/dataPoints?pageSize=50", method="GET", headers=headers),
            "get:nutrition": lambda: _google_https_json(f"{api_base}/nutrition-log/dataPoints?pageSize=100", method="GET", headers=headers),
            "get:hydration": lambda: _google_https_json(f"{api_base}/hydration-log/dataPoints?pageSize=100", method="GET", headers=headers),
        }
        prefetched: dict[str, tuple[object, Exception | None]] = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            fut_map = {pool.submit(fn): key for key, fn in prefetch_tasks.items()}
            for fut in concurrent.futures.as_completed(fut_map):
                key = fut_map[fut]
                try:
                    prefetched[key] = (fut.result(), None)
                except Exception as exc:  # noqa: BLE001
                    prefetched[key] = (None, exc)

        def get_prefetched(key: str):
            val, exc = prefetched.get(key, (None, None))
            if exc is not None:
                raise exc
            return val

        def fetch_rollup(dt_slug: str) -> list[dict]:
            return get_prefetched(f"rollup:{dt_slug}") or []

        # 1. DAILY STEPS
        try:
            for pt in fetch_rollup("steps"):
                if not isinstance(pt, dict):
                    continue
                d_str = _extract_civil_date(pt.get("civilStartTime") or pt.get("startTime"))
                st_obj = pt.get("steps") or {}
                cnt = _to_int(st_obj.get("countSum") if isinstance(st_obj, dict) else None)
                if d_str and cnt is not None and 0 <= cnt <= 250000:
                    ensure_day(d_str)["steps"] = cnt
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health steps sync notice: %s", type(exc).__name__)
            add_warning("steps")

        # 2. DAILY TOTAL CALORIES BURNED
        try:
            for pt in fetch_rollup("total-calories"):
                if not isinstance(pt, dict):
                    continue
                d_str = _extract_civil_date(pt.get("civilStartTime") or pt.get("startTime"))
                tc_obj = pt.get("totalCalories") or {}
                kcal = _to_int(tc_obj.get("kcalSum") if isinstance(tc_obj, dict) else None)
                if d_str and kcal is not None and 0 <= kcal <= 20000:
                    ensure_day(d_str)["caloriesBurned"] = kcal
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health total-calories sync notice: %s", type(exc).__name__)
            add_warning("total-calories")

        # 3. DAILY ACTIVE ZONE MINUTES
        try:
            for pt in fetch_rollup("active-zone-minutes"):
                if not isinstance(pt, dict):
                    continue
                d_str = _extract_civil_date(pt.get("civilStartTime") or pt.get("startTime"))
                azm_obj = pt.get("activeZoneMinutes") or {}
                if d_str and isinstance(azm_obj, dict):
                    fb = _to_int(azm_obj.get("sumInFatBurnHeartZone")) or 0
                    ca = _to_int(azm_obj.get("sumInCardioHeartZone")) or 0
                    pk = _to_int(azm_obj.get("sumInPeakHeartZone")) or 0
                    # Google Health API v4 zone sums are already in Active Zone Minute points
                    total_azm = min(1440, max(0, fb + ca + pk))
                    ensure_day(d_str)["activeZoneMin"] = total_azm
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health active-zone-minutes sync notice: %s", type(exc).__name__)
            add_warning("active-zone-minutes")

        # 4. DAILY ACTIVE MINUTES (Moderate + Vigorous)
        try:
            for pt in fetch_rollup("active-minutes"):
                if not isinstance(pt, dict):
                    continue
                d_str = _extract_civil_date(pt.get("civilStartTime") or pt.get("startTime"))
                am_obj = pt.get("activeMinutes") or {}
                buckets = am_obj.get("activeMinutesRollupByActivityLevel") if isinstance(am_obj, dict) else None
                if d_str and isinstance(buckets, list):
                    mod_vig = 0
                    for b in buckets:
                        if not isinstance(b, dict):
                            continue
                        lvl = str(b.get("activityLevel", "")).upper()
                        if lvl in ("MODERATE", "VIGOROUS"):
                            mod_vig += _to_int(b.get("activeMinutesSum")) or 0
                    ensure_day(d_str)["activeMinModVig"] = min(1440, max(0, mod_vig))
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health active-minutes sync notice: %s", type(exc).__name__)
            add_warning("active-minutes")

        # 5. DAILY DISTANCE
        try:
            for pt in fetch_rollup("distance"):
                if not isinstance(pt, dict):
                    continue
                d_str = _extract_civil_date(pt.get("civilStartTime") or pt.get("startTime"))
                dist_obj = pt.get("distance") or {}
                mm = _to_float(dist_obj.get("millimetersSum") if isinstance(dist_obj, dict) else None)
                if d_str and mm is not None and 0 <= mm <= 300_000_000:
                    ensure_day(d_str)["distanceKm"] = round(mm / 1_000_000.0, 2)
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health distance sync notice: %s", type(exc).__name__)
            add_warning("distance")

        # 6. SLEEP + STAGES (Deep / REM / Light / Awake)
        try:
            sleep_resp = get_prefetched("get:sleep")
            s_points = (sleep_resp.get("dataPoints") or []) if isinstance(sleep_resp, dict) else []
            sleep_acc: dict[str, dict[str, int]] = {}
            for pt in s_points:
                if not isinstance(pt, dict):
                    continue
                slp = pt.get("sleep") or {}
                if not isinstance(slp, dict):
                    continue
                iv = slp.get("interval") or {}
                wake_date = _extract_local_date(
                    iv.get("endTime") or iv.get("startTime"),
                    iv.get("endUtcOffset") or iv.get("startUtcOffset"),
                )
                if not wake_date or wake_date < start_date.isoformat():
                    continue
                deep_m = rem_m = light_m = awake_m = asleep_m = 0
                summary = slp.get("summary")
                if isinstance(summary, dict):
                    s_asleep = _to_int(summary.get("minutesAsleep"))
                    s_awake = _to_int(summary.get("minutesAwake"))
                    st_sum = summary.get("stagesSummary")
                    if isinstance(st_sum, list) and st_sum:
                        for sb in st_sum:
                            if not isinstance(sb, dict):
                                continue
                            stype = str(sb.get("type", "")).upper()
                            smins = _to_int(sb.get("minutes")) or 0
                            if "DEEP" in stype:
                                deep_m += smins
                            elif "REM" in stype:
                                rem_m += smins
                            elif "LIGHT" in stype:
                                light_m += smins
                            elif "AWAKE" in stype:
                                awake_m += smins
                    if s_asleep is not None and s_asleep > 0:
                        asleep_m = s_asleep
                    elif deep_m or rem_m or light_m:
                        asleep_m = deep_m + rem_m + light_m
                    if awake_m == 0 and s_awake is not None and s_awake >= 0:
                        awake_m = s_awake

                if asleep_m == 0:
                    stages = slp.get("stages")
                    if isinstance(stages, list) and stages:
                        for stg in stages:
                            if not isinstance(stg, dict):
                                continue
                            stg_type = str(stg.get("type") or stg.get("stage") or "").upper()
                            s_iv = stg.get("interval") if isinstance(stg.get("interval"), dict) else stg
                            t0 = _parse_iso_timestamp_sec(str(s_iv.get("startTime", "")))
                            t1 = _parse_iso_timestamp_sec(str(s_iv.get("endTime", "")))
                            if t0 is None or t1 is None or t1 <= t0:
                                continue
                            seg_m = int(round((t1 - t0) / 60.0))
                            if "AWAKE" in stg_type:
                                awake_m += seg_m
                            elif "DEEP" in stg_type:
                                deep_m += seg_m
                                asleep_m += seg_m
                            elif "REM" in stg_type:
                                rem_m += seg_m
                                asleep_m += seg_m
                            elif "LIGHT" in stg_type:
                                light_m += seg_m
                                asleep_m += seg_m
                            else:
                                asleep_m += seg_m
                if asleep_m == 0:
                    t0 = _parse_iso_timestamp_sec(str(iv.get("startTime", "")))
                    t1 = _parse_iso_timestamp_sec(str(iv.get("endTime", "")))
                    if t0 is not None and t1 is not None and t1 > t0:
                        asleep_m = int(round((t1 - t0) / 60.0))
                if 20 <= asleep_m <= 1440:
                    acc = sleep_acc.setdefault(
                        wake_date, {"asleep": 0, "deep": 0, "rem": 0, "light": 0, "awake": 0}
                    )
                    acc["asleep"] = min(1440, acc["asleep"] + asleep_m)
                    acc["deep"] = min(1440, acc["deep"] + deep_m)
                    acc["rem"] = min(1440, acc["rem"] + rem_m)
                    acc["light"] = min(1440, acc["light"] + light_m)
                    acc["awake"] = min(1440, acc["awake"] + awake_m)
            for d_str, acc in sleep_acc.items():
                day_entry = ensure_day(d_str)
                day_entry["sleepMin"] = acc["asleep"]
                if acc["deep"] or acc["rem"] or acc["light"]:
                    day_entry["sleepDeepMin"] = acc["deep"]
                    day_entry["sleepRemMin"] = acc["rem"]
                    day_entry["sleepLightMin"] = acc["light"]
                    day_entry["sleepAwakeMin"] = acc["awake"]
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health sleep sync notice: %s", type(exc).__name__)
            add_warning("sleep")

        # 7. DAILY RESTING HEART RATE
        try:
            rhr_resp = get_prefetched("get:rhr")
            for pt in (rhr_resp.get("dataPoints") or []) if isinstance(rhr_resp, dict) else []:
                if not isinstance(pt, dict):
                    continue
                payload = pt.get("dailyRestingHeartRate") or {}
                if not isinstance(payload, dict):
                    continue
                d_str = _extract_civil_date(payload.get("date"))
                bpm = _to_float(payload.get("beatsPerMinute") or payload.get("restingHeartRateBpm"))
                if d_str and d_str >= start_date.isoformat() and bpm is not None and 25 <= bpm <= 180:
                    ensure_day(d_str)["rhrBpm"] = round(bpm, 1)
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health RHR sync notice: %s", type(exc).__name__)
            add_warning("rhr")

        # 8. DAILY HEART RATE VARIABILITY (HRV + sleeping non-REM HR)
        sleep_hr_by_date: dict[str, float] = {}
        try:
            hrv_resp = get_prefetched("get:hrv")
            for pt in (hrv_resp.get("dataPoints") or []) if isinstance(hrv_resp, dict) else []:
                if not isinstance(pt, dict):
                    continue
                payload = pt.get("dailyHeartRateVariability") or {}
                if not isinstance(payload, dict):
                    continue
                d_str = _extract_civil_date(payload.get("date"))
                hrv_val = _to_float(payload.get("averageHeartRateVariabilityMilliseconds"))
                if d_str and d_str >= start_date.isoformat() and hrv_val is not None and 1 <= hrv_val <= 300:
                    ensure_day(d_str)["hrvMs"] = round(hrv_val, 1)
                nrem_hr = _to_float(payload.get("nonRemHeartRateBeatsPerMinute"))
                if d_str and nrem_hr is not None and 30 <= nrem_hr <= 160:
                    sleep_hr_by_date[d_str] = nrem_hr
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health HRV sync notice: %s", type(exc).__name__)
            add_warning("hrv")

        # 9. DAILY OXYGEN SATURATION (SpO2)
        try:
            spo2_resp = get_prefetched("get:spo2")
            for pt in (spo2_resp.get("dataPoints") or []) if isinstance(spo2_resp, dict) else []:
                if not isinstance(pt, dict):
                    continue
                payload = pt.get("dailyOxygenSaturation") or {}
                if not isinstance(payload, dict):
                    continue
                d_str = _extract_civil_date(payload.get("date"))
                pct = _to_float(payload.get("averagePercentage"))
                if d_str and d_str >= start_date.isoformat() and pct is not None and 70 <= pct <= 100:
                    ensure_day(d_str)["spo2Pct"] = round(pct, 1)
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health SpO2 sync notice: %s", type(exc).__name__)
            add_warning("spo2")

        # 10. DAILY RESPIRATORY RATE
        try:
            rr_resp = get_prefetched("get:resp-rate")
            for pt in (rr_resp.get("dataPoints") or []) if isinstance(rr_resp, dict) else []:
                if not isinstance(pt, dict):
                    continue
                payload = pt.get("dailyRespiratoryRate") or {}
                if not isinstance(payload, dict):
                    continue
                d_str = _extract_civil_date(payload.get("date"))
                br = _to_float(payload.get("breathsPerMinute"))
                if d_str and d_str >= start_date.isoformat() and br is not None and 4 <= br <= 60:
                    ensure_day(d_str)["respRate"] = round(br, 1)
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health respiratory-rate sync notice: %s", type(exc).__name__)
            add_warning("resp-rate")

        # 11. VO2 MAX (keep recent + latest historical reading)
        try:
            vo2_resp = get_prefetched("get:vo2-max")
            vo2_points = (vo2_resp.get("dataPoints") or []) if isinstance(vo2_resp, dict) else []
            latest_vo2: tuple[str, float] | None = None
            for pt in vo2_points:
                if not isinstance(pt, dict):
                    continue
                payload = pt.get("vo2Max") or {}
                if not isinstance(payload, dict):
                    continue
                d_str = _extract_civil_date(payload.get("sampleTime"))
                v = _to_float(payload.get("vo2Max"))
                if d_str and v is not None and 10 <= v <= 100:
                    if latest_vo2 is None or d_str > latest_vo2[0]:
                        latest_vo2 = (d_str, round(v, 1))
                    if d_str >= start_date.isoformat():
                        ensure_day(d_str)["vo2Max"] = round(v, 1)
            if latest_vo2:
                ensure_day(latest_vo2[0])["vo2Max"] = latest_vo2[1]
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health VO2 max sync notice: %s", type(exc).__name__)
            add_warning("vo2-max")

        # 12. WEIGHT (keep all >= start_date + latest historical weigh-in)
        try:
            wt_resp = get_prefetched("get:weight")
            w_points = (wt_resp.get("dataPoints") or []) if isinstance(wt_resp, dict) else []
            latest_wt: tuple[str, float] | None = None
            for pt in w_points:
                if not isinstance(pt, dict):
                    continue
                w_obj = pt.get("weight") or {}
                if not isinstance(w_obj, dict):
                    continue
                d_str = _extract_civil_date(w_obj.get("sampleTime") or w_obj.get("time") or w_obj.get("date"))
                grams = _to_float(w_obj.get("weightGrams"))
                kg = grams / 1000.0 if grams is not None else _to_float(w_obj.get("weightKilograms") or w_obj.get("kilograms"))
                if d_str and kg is not None and 20 <= kg <= 300:
                    if latest_wt is None or d_str > latest_wt[0]:
                        latest_wt = (d_str, round(kg, 2))
                    if d_str >= start_date.isoformat():
                        ensure_day(d_str)["weightKg"] = round(kg, 2)
            if latest_wt:
                ensure_day(latest_wt[0])["weightKg"] = latest_wt[1]
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health weight sync notice: %s", type(exc).__name__)
            add_warning("weight")

        # 13. BODY FAT % (keep all >= start_date + latest historical entry)
        try:
            bf_resp = get_prefetched("get:body-fat")
            bf_points = (bf_resp.get("dataPoints") or []) if isinstance(bf_resp, dict) else []
            latest_bf: tuple[str, float] | None = None
            for pt in bf_points:
                if not isinstance(pt, dict):
                    continue
                bf_obj = pt.get("bodyFat") or {}
                if not isinstance(bf_obj, dict):
                    continue
                d_str = _extract_civil_date(bf_obj.get("sampleTime") or bf_obj.get("time"))
                pct = _to_float(bf_obj.get("percentage"))
                if d_str and pct is not None and 2 <= pct <= 70:
                    if latest_bf is None or d_str > latest_bf[0]:
                        latest_bf = (d_str, round(pct, 1))
                    if d_str >= start_date.isoformat():
                        ensure_day(d_str)["bodyFatPct"] = round(pct, 1)
            if latest_bf:
                ensure_day(latest_bf[0])["bodyFatPct"] = latest_bf[1]
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health body-fat sync notice: %s", type(exc).__name__)
            add_warning("body-fat")

        now_ms = int(time.time() * 1000)

        # 14. EXERCISES / WORKOUTS (Fitbit Air workouts: gym, runs, walks, treadmill)
        try:
            ex_resp = get_prefetched("get:exercise")
            for pt in (ex_resp.get("dataPoints") or []) if isinstance(ex_resp, dict) else []:
                if not isinstance(pt, dict):
                    continue
                ex = pt.get("exercise") or {}
                if not isinstance(ex, dict):
                    continue
                iv = ex.get("interval") or {}
                s_date = _extract_local_date(
                    iv.get("startTime"),
                    iv.get("startUtcOffset"),
                )
                if not s_date or s_date < min("2026-11-01", start_date.isoformat()):
                    continue
                dur_sec = _parse_duration_sec(ex.get("activeDuration"))
                if dur_sec is None:
                    t0 = _parse_iso_timestamp_sec(str(iv.get("startTime", "")))
                    t1 = _parse_iso_timestamp_sec(str(iv.get("endTime", "")))
                    if t0 is not None and t1 is not None and t1 > t0:
                        dur_sec = int(round(t1 - t0))
                dur_sec = max(0, dur_sec or 0)
                ex_type = str(ex.get("exerciseType", "WORKOUT")).strip()[:40] or "WORKOUT"
                disp_name = str(ex.get("displayName") or ex_type.replace("_", " ").title()).strip()[:100]
                ms = ex.get("metricsSummary") if isinstance(ex.get("metricsSummary"), dict) else {}
                cals = _to_int(ms.get("caloriesKcal"))
                dist_mm = _to_float(ms.get("distanceMillimeters"))
                dist_km = round(dist_mm / 1_000_000.0, 2) if dist_mm is not None and dist_mm > 0 else None
                ex_steps = _to_int(ms.get("steps"))
                avg_hr = _to_float(ms.get("averageHeartRateBeatsPerMinute"))
                azm = _to_int(ms.get("activeZoneMinutes"))
                eid = _stable_point_id(
                    str(pt.get("name") or f"{s_date}:{ex_type}:{dur_sec}:{cals}"),
                    "ex",
                )
                exercise_rows.append(
                    (
                        eid,
                        s_date,
                        disp_name,
                        ex_type,
                        dur_sec,
                        cals if cals is not None and 0 <= cals <= 15000 else None,
                        dist_km if dist_km is not None and dist_km <= 300 else None,
                        ex_steps if ex_steps is not None and 0 <= ex_steps <= 250000 else None,
                        round(avg_hr, 1) if avg_hr is not None and 30 <= avg_hr <= 240 else None,
                        azm if azm is not None and 0 <= azm <= 1440 else None,
                        now_ms,
                    )
                )
        except (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health exercise sync notice: %s", type(exc).__name__)
            add_warning("exercise")

        # 15. NUTRITION LOGS (Food, Calories, Protein, Carbs, Fat, Fiber, Sugar, Sodium)
        nutrition_scope_granted = True
        try:
            nutr_resp = get_prefetched("get:nutrition")
            nutr_daily: dict[str, dict[str, float]] = {}
            for pt in (nutr_resp.get("dataPoints") or []) if isinstance(nutr_resp, dict) else []:
                if not isinstance(pt, dict):
                    continue
                nl = pt.get("nutritionLog") or {}
                if not isinstance(nl, dict):
                    continue
                iv = nl.get("interval") or {}
                l_date = _extract_local_date(
                    iv.get("startTime") or iv.get("endTime"),
                    iv.get("startUtcOffset") or iv.get("endUtcOffset"),
                ) or _extract_civil_date(iv)
                if not l_date or l_date < start_date.isoformat():
                    continue
                mtype = str(nl.get("mealType", "MEAL")).strip()[:32] or "MEAL"
                fname = str(nl.get("foodDisplayName") or "Logged food").strip()[:120]
                energy_obj = nl.get("energy") if isinstance(nl.get("energy"), dict) else {}
                kcal = _to_float(energy_obj.get("kcal"))
                carb_obj = nl.get("totalCarbohydrate") if isinstance(nl.get("totalCarbohydrate"), dict) else {}
                carbs_g = _to_float(carb_obj.get("grams"))
                fat_obj = nl.get("totalFat") if isinstance(nl.get("totalFat"), dict) else {}
                fat_g = _to_float(fat_obj.get("grams"))
                prot_g: float | None = None
                fiber_g: float | None = None
                sugar_g: float | None = None
                sodium_mg: float | None = None

                nutrients = nl.get("nutrients")
                if isinstance(nutrients, list):
                    for item in nutrients:
                        if not isinstance(item, dict):
                            continue
                        n_name = str(item.get("nutrient", "")).upper()
                        qty = item.get("quantity") if isinstance(item.get("quantity"), dict) else {}
                        grams_val = _to_float(qty.get("grams"))
                        mg_val = _to_float(qty.get("milligrams"))
                        if grams_val is None and mg_val is not None:
                            grams_val = mg_val / 1000.0
                        if grams_val is None:
                            continue
                        if "PROTEIN" in n_name:
                            prot_g = (prot_g or 0.0) + grams_val
                        elif "FIBER" in n_name:
                            fiber_g = (fiber_g or 0.0) + grams_val
                        elif "SUGAR" in n_name:
                            sugar_g = (sugar_g or 0.0) + grams_val
                        elif "SODIUM" in n_name:
                            sodium_mg = (sodium_mg or 0.0) + (mg_val if mg_val is not None else grams_val * 1000.0)
                        elif carbs_g is None and "CARB" in n_name:
                            carbs_g = grams_val
                        elif fat_g is None and n_name in ("FAT", "TOTAL_FAT"):
                            fat_g = grams_val

                acc = nutr_daily.setdefault(
                    l_date,
                    {"kcal": 0.0, "prot": 0.0, "carbs": 0.0, "fat": 0.0, "fiber": 0.0, "sugar": 0.0, "sodium": 0.0},
                )
                if kcal is not None and kcal >= 0:
                    acc["kcal"] += kcal
                if prot_g is not None and prot_g >= 0:
                    acc["prot"] += prot_g
                if carbs_g is not None and carbs_g >= 0:
                    acc["carbs"] += carbs_g
                if fat_g is not None and fat_g >= 0:
                    acc["fat"] += fat_g
                if fiber_g is not None and fiber_g >= 0:
                    acc["fiber"] += fiber_g
                if sugar_g is not None and sugar_g >= 0:
                    acc["sugar"] += sugar_g
                if sodium_mg is not None and sodium_mg >= 0:
                    acc["sodium"] += sodium_mg

                lid = _stable_point_id(
                    str(pt.get("name") or f"{l_date}:{mtype}:{fname}:{kcal}"),
                    "nl",
                )
                nutrition_rows.append(
                    (
                        lid,
                        l_date,
                        mtype,
                        fname,
                        int(round(kcal)) if kcal is not None and 0 <= kcal <= 10000 else None,
                        round(prot_g, 1) if prot_g is not None and 0 <= prot_g <= 500 else None,
                        round(carbs_g, 1) if carbs_g is not None and 0 <= carbs_g <= 1000 else None,
                        round(fat_g, 1) if fat_g is not None and 0 <= fat_g <= 500 else None,
                        round(fiber_g, 1) if fiber_g is not None and 0 <= fiber_g <= 200 else None,
                        now_ms,
                    )
                )
            for d_str, acc in nutr_daily.items():
                day_entry = ensure_day(d_str)
                if acc["kcal"] > 0:
                    day_entry["foodKcal"] = min(20000, int(round(acc["kcal"])))
                if acc["prot"] > 0:
                    day_entry["proteinG"] = round(min(1000.0, acc["prot"]), 1)
                if acc["carbs"] > 0:
                    day_entry["carbsG"] = round(min(2000.0, acc["carbs"]), 1)
                if acc["fat"] > 0:
                    day_entry["fatG"] = round(min(1000.0, acc["fat"]), 1)
                if acc["fiber"] > 0:
                    day_entry["fiberG"] = round(min(300.0, acc["fiber"]), 1)
                if acc["sugar"] > 0:
                    day_entry["sugarG"] = round(min(1000.0, acc["sugar"]), 1)
                if acc["sodium"] > 0:
                    day_entry["sodiumMg"] = round(min(30000.0, acc["sodium"]), 0)
        except urllib.error.HTTPError as exc:
            if exc.code == 403:
                nutrition_scope_granted = False
                add_warning("nutrition_scope_needed")
            else:
                logger.warning("Google Health nutrition-log sync HTTP %s", exc.code)
                add_warning("nutrition")
        except (urllib.error.URLError, OSError, ValueError) as exc:
            logger.warning("Google Health nutrition-log sync notice: %s", type(exc).__name__)
            add_warning("nutrition")

        # 16. HYDRATION LOGS (Water intake in ml)
        if nutrition_scope_granted:
            try:
                hyd_resp = get_prefetched("get:hydration")
                water_daily: dict[str, float] = {}
                for pt in (hyd_resp.get("dataPoints") or []) if isinstance(hyd_resp, dict) else []:
                    if not isinstance(pt, dict):
                        continue
                    hl = pt.get("hydrationLog") or {}
                    if not isinstance(hl, dict):
                        continue
                    iv = hl.get("interval") or {}
                    l_date = _extract_local_date(
                        iv.get("startTime") or iv.get("endTime"),
                        iv.get("startUtcOffset") or iv.get("endUtcOffset"),
                    ) or _extract_civil_date(iv)
                    if not l_date or l_date < start_date.isoformat():
                        continue
                    amt = hl.get("amountConsumed") if isinstance(hl.get("amountConsumed"), dict) else {}
                    ml = _to_float(amt.get("milliliters"))
                    if ml is not None and 0 < ml <= 25000:
                        water_daily[l_date] = water_daily.get(l_date, 0.0) + ml
                for d_str, total_ml in water_daily.items():
                    ensure_day(d_str)["waterMl"] = min(25000, int(round(total_ml)))
            except urllib.error.HTTPError as exc:
                if exc.code == 403:
                    nutrition_scope_granted = False
                    add_warning("nutrition_scope_needed")
                else:
                    logger.warning("Google Health hydration-log sync HTTP %s", exc.code)
                    add_warning("hydration")
            except (urllib.error.URLError, OSError, ValueError) as exc:
                logger.warning("Google Health hydration-log sync notice: %s", type(exc).__name__)
                add_warning("hydration")

        # Derive Fitbit-style Sleep Score (0-100) from duration (48), Deep+REM (27), efficiency & sleeping HR (25)
        for d_str, vals in daily.items():
            asleep = vals.get("sleepMin")
            if asleep is None or asleep < 30:
                continue
            # 1. Duration pillar (up to 48 pts; optimal 7.5-8.5h = 450-510 min)
            if asleep >= 480:
                dur_pts = 48.0 if asleep <= 540 else max(40.0, 48.0 - (asleep - 540) * 0.04)
            else:
                dur_pts = max(8.0, 48.0 * (asleep / 480.0) ** 1.15)
            # 2. Deep & REM restorative pillar (separate Deep ~18% & REM ~24% targets -> up to 27 pts)
            deep = vals.get("sleepDeepMin") or 0
            rem = vals.get("sleepRemMin") or 0
            if deep > 0 or rem > 0:
                deep_pts = min(13.5, (deep / float(asleep) / 0.18) * 13.5)
                rem_pts = min(13.5, (rem / float(asleep) / 0.24) * 13.5)
                stage_pts = max(4.0, deep_pts + rem_pts)
            else:
                stage_pts = 18.0
            # 3. Restoration & efficiency pillar (up to 25 pts)
            awake = vals.get("sleepAwakeMin") or 0
            total_in_bed = max(asleep, asleep + awake)
            efficiency = asleep / float(total_in_bed)
            eff_norm = min(1.0, max(0.0, (efficiency - 0.70) / 0.27))
            rhr = vals.get("rhrBpm")
            nrem_hr = sleep_hr_by_date.get(d_str)
            if rhr is not None and nrem_hr is not None:
                hr_drop = rhr - nrem_hr
                hr_norm = min(1.0, max(0.25, (hr_drop + 1.0) / 13.0))
                rest_pts = eff_norm * 17.0 + hr_norm * 8.0
            else:
                rest_pts = eff_norm * 23.0
            vals["sleepScore"] = max(1, min(99, int(round(dur_pts + stage_pts + rest_pts))))

        metric_keys = (
            "sleepMin", "sleepDeepMin", "sleepRemMin", "sleepLightMin", "sleepAwakeMin", "sleepScore",
            "rhrBpm", "hrvMs", "spo2Pct", "respRate", "vo2Max",
            "weightKg", "bodyFatPct", "steps", "caloriesBurned", "activeZoneMin",
            "activeMinModVig", "distanceKm", "foodKcal", "proteinG", "carbsG",
            "fatG", "fiberG", "sugarG", "sodiumMg", "waterMl",
        )
        upsert_rows = [
            (d_str,) + tuple(vals[k] for k in metric_keys) + (now_ms,)
            for d_str, vals in daily.items()
            if any(vals[k] is not None for k in metric_keys)
        ]

        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                if upsert_rows:
                    conn.executemany(
                        """
                        INSERT INTO health_daily_metrics (
                            metric_date, sleep_min, sleep_deep_min, sleep_rem_min, sleep_light_min,
                            sleep_awake_min, sleep_score, rhr_bpm, hrv_ms, spo2_pct, resp_rate, vo2_max,
                            weight_kg, body_fat_pct, steps, calories_burned, active_zone_min,
                            active_min_mod_vig, distance_km, food_kcal, protein_g, carbs_g,
                            fat_g, fiber_g, sugar_g, sodium_mg, water_ml, updated_at
                        ) VALUES (
                            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
                        )
                        ON CONFLICT(metric_date) DO UPDATE SET
                            sleep_min = COALESCE(excluded.sleep_min, health_daily_metrics.sleep_min),
                            sleep_deep_min = COALESCE(excluded.sleep_deep_min, health_daily_metrics.sleep_deep_min),
                            sleep_rem_min = COALESCE(excluded.sleep_rem_min, health_daily_metrics.sleep_rem_min),
                            sleep_light_min = COALESCE(excluded.sleep_light_min, health_daily_metrics.sleep_light_min),
                            sleep_awake_min = COALESCE(excluded.sleep_awake_min, health_daily_metrics.sleep_awake_min),
                            sleep_score = COALESCE(excluded.sleep_score, health_daily_metrics.sleep_score),
                            rhr_bpm = COALESCE(excluded.rhr_bpm, health_daily_metrics.rhr_bpm),
                            hrv_ms = COALESCE(excluded.hrv_ms, health_daily_metrics.hrv_ms),
                            spo2_pct = COALESCE(excluded.spo2_pct, health_daily_metrics.spo2_pct),
                            resp_rate = COALESCE(excluded.resp_rate, health_daily_metrics.resp_rate),
                            vo2_max = COALESCE(excluded.vo2_max, health_daily_metrics.vo2_max),
                            weight_kg = COALESCE(excluded.weight_kg, health_daily_metrics.weight_kg),
                            body_fat_pct = COALESCE(excluded.body_fat_pct, health_daily_metrics.body_fat_pct),
                            steps = COALESCE(excluded.steps, health_daily_metrics.steps),
                            calories_burned = COALESCE(excluded.calories_burned, health_daily_metrics.calories_burned),
                            active_zone_min = COALESCE(excluded.active_zone_min, health_daily_metrics.active_zone_min),
                            active_min_mod_vig = COALESCE(excluded.active_min_mod_vig, health_daily_metrics.active_min_mod_vig),
                            distance_km = COALESCE(excluded.distance_km, health_daily_metrics.distance_km),
                            food_kcal = COALESCE(excluded.food_kcal, health_daily_metrics.food_kcal),
                            protein_g = COALESCE(excluded.protein_g, health_daily_metrics.protein_g),
                            carbs_g = COALESCE(excluded.carbs_g, health_daily_metrics.carbs_g),
                            fat_g = COALESCE(excluded.fat_g, health_daily_metrics.fat_g),
                            fiber_g = COALESCE(excluded.fiber_g, health_daily_metrics.fiber_g),
                            sugar_g = COALESCE(excluded.sugar_g, health_daily_metrics.sugar_g),
                            sodium_mg = COALESCE(excluded.sodium_mg, health_daily_metrics.sodium_mg),
                            water_ml = COALESCE(excluded.water_ml, health_daily_metrics.water_ml),
                            updated_at = excluded.updated_at
                        """,
                        upsert_rows,
                    )
                if exercise_rows:
                    conn.executemany(
                        """
                        INSERT INTO health_exercises (
                            exercise_id, start_date, name, exercise_type, duration_sec,
                            calories, distance_km, steps, avg_hr, active_zone_min, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(exercise_id) DO UPDATE SET
                            start_date = excluded.start_date,
                            name = excluded.name,
                            exercise_type = excluded.exercise_type,
                            duration_sec = excluded.duration_sec,
                            calories = excluded.calories,
                            distance_km = excluded.distance_km,
                            steps = excluded.steps,
                            avg_hr = excluded.avg_hr,
                            active_zone_min = excluded.active_zone_min,
                            updated_at = excluded.updated_at
                        """,
                        exercise_rows,
                    )
                if nutrition_rows:
                    conn.executemany(
                        """
                        INSERT INTO health_nutrition_logs (
                            log_id, log_date, meal_type, food_name, calories,
                            protein_g, carbs_g, fat_g, fiber_g, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(log_id) DO UPDATE SET
                            log_date = excluded.log_date,
                            meal_type = excluded.meal_type,
                            food_name = excluded.food_name,
                            calories = excluded.calories,
                            protein_g = excluded.protein_g,
                            carbs_g = excluded.carbs_g,
                            fat_g = excluded.fat_g,
                            fiber_g = excluded.fiber_g,
                            updated_at = excluded.updated_at
                        """,
                        nutrition_rows,
                    )
                conn.execute(
                    "UPDATE google_health_auth SET last_synced_at = ? WHERE id = 1",
                    (now_ms,),
                )
                if nutrition_scope_granted:
                    conn.execute(
                        """
                        UPDATE google_health_auth
                        SET granted_scope = CASE
                            WHEN instr(granted_scope, ?) > 0 THEN granted_scope
                            ELSE trim(granted_scope || ' ' || ?)
                        END
                        WHERE id = 1
                        """,
                        (GOOGLE_HEALTH_NUTRITION_SCOPE, GOOGLE_HEALTH_NUTRITION_SCOPE),
                    )
                conn.commit()
                _save_snapshot(conn)
                state_data = _read_state_from_conn(conn)
            finally:
                conn.close()
        return (
            len(upsert_rows),
            {
                "metrics": state_data.get("healthMetrics", []),
                "exercises": state_data.get("healthExercises", []),
                "nutritionLogs": state_data.get("healthNutritionLogs", []),
                "hasNutritionScope": nutrition_scope_granted,
            },
            now_ms,
            warnings,
        )

    def _handle_google_health_connect(self, signed_session: str, is_new_session: bool) -> None:
        client_id, client_secret = get_google_health_config()
        if not client_id or not client_secret:
            self._send_redirect("/?ghealth=not_configured", signed_session, is_new_session)
            return
        redirect_uri = f"{self._get_safe_base_url()}/api/google-health/callback"
        oauth_state = create_oauth_state(signed_session, purpose="ghealth_oauth")
        params = urlencode(
            {
                "client_id": client_id,
                "redirect_uri": redirect_uri,
                "response_type": "code",
                "scope": GOOGLE_HEALTH_SCOPES,
                "access_type": "offline",
                "prompt": "consent",
                "include_granted_scopes": "true",
                "state": oauth_state,
            }
        )
        self._send_redirect(
            f"https://accounts.google.com/o/oauth2/v2/auth?{params}",
            signed_session=signed_session,
            is_new_session=is_new_session,
        )

    def _handle_google_health_callback(self, query_str: str, signed_session: str) -> None:
        params = parse_qs(query_str)
        if params.get("error"):
            err_code = str((params.get("error") or ["denied"])[0])[:64]
            logger.warning("Google Health OAuth returned error: %s", err_code)
            self._send_redirect("/?ghealth=denied")
            return
        code = (params.get("code") or [""])[0].strip()
        state_param = (params.get("state") or [""])[0].strip()
        if not code or not verify_oauth_state(signed_session, state_param, purpose="ghealth_oauth"):
            logger.warning("Google Health OAuth state verification failed (check 127.0.0.1 vs localhost cookie host)")
            self._send_redirect("/?ghealth=invalid_state")
            return

        client_id, client_secret = get_google_health_config()
        if not client_id or not client_secret:
            self._send_redirect("/?ghealth=not_configured")
            return

        redirect_uri = f"{self._get_safe_base_url()}/api/google-health/callback"
        try:
            token_resp = _google_https_json(
                "https://oauth2.googleapis.com/token",
                method="POST",
                form_data={
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "code": code,
                    "redirect_uri": redirect_uri,
                    "grant_type": "authorization_code",
                },
            )
            if not isinstance(token_resp, dict) or not token_resp.get("access_token"):
                logger.warning("Google Health token response missing access_token")
                self._send_redirect("/?ghealth=error")
                return

            access_token = str(token_resp["access_token"])
            refresh_token = str(token_resp.get("refresh_token", ""))
            granted_scope = str(token_resp.get("scope", "") or (params.get("scope") or [""])[0])[:1000]
            expires_in = int(token_resp.get("expires_in", 3600))
            expires_at = int(time.time()) + expires_in
            now_ms = int(time.time() * 1000)

            with _db_lock:
                conn = sqlite3.connect(DB_PATH)
                try:
                    conn.execute(
                        """
                        INSERT INTO google_health_auth (
                            id, access_token, refresh_token, expires_at, last_synced_at, granted_scope
                        ) VALUES (1, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                            access_token = excluded.access_token,
                            refresh_token = CASE
                                WHEN excluded.refresh_token != '' THEN excluded.refresh_token
                                ELSE google_health_auth.refresh_token
                            END,
                            expires_at = excluded.expires_at,
                            last_synced_at = excluded.last_synced_at,
                            granted_scope = CASE
                                WHEN excluded.granted_scope != '' THEN excluded.granted_scope
                                ELSE google_health_auth.granted_scope
                            END
                        """,
                        (access_token, refresh_token, expires_at, now_ms, granted_scope),
                    )
                    conn.commit()
                finally:
                    conn.close()

            self._sync_google_health_metrics_server_side()
            self._send_redirect("/?ghealth=connected")
        except urllib.error.HTTPError as exc:
            err_code = "http_error"
            try:
                err_body = json.loads(exc.read().decode("utf-8"))
                err_code = str(err_body.get("error", err_code))[:64]
            except (ValueError, OSError):
                pass
            logger.warning(
                "Google Health OAuth token exchange HTTP %s (%s) for redirect_uri=%s",
                exc.code,
                err_code,
                redirect_uri,
            )
            self._send_redirect("/?ghealth=error")
        except (urllib.error.URLError, OSError, ValueError, RuntimeError, sqlite3.Error):
            logger.exception("Google Health OAuth callback exchange failed")
            self._send_redirect("/?ghealth=error")

    def _handle_google_health_sync(self, data: dict) -> None:
        raw_start = str(data.get("startDate", "")).strip() if isinstance(data, dict) else ""
        raw_end = str(data.get("endDate", "")).strip() if isinstance(data, dict) else ""
        req_start = raw_start if ISO_DATE_PATTERN.match(raw_start) else None
        req_end = raw_end if ISO_DATE_PATTERN.match(raw_end) else None
        try:
            count, bundle, synced_at, warnings = self._sync_google_health_metrics_server_side(
                req_start_date=req_start,
                req_end_date=req_end,
            )
            self._send_json(
                200,
                {
                    "ok": True,
                    "syncedDays": count,
                    "lastSyncedAt": synced_at,
                    "warnings": warnings,
                    "hasNutritionScope": bundle.get("hasNutritionScope", False),
                    "metrics": bundle.get("metrics", []),
                    "exercises": bundle.get("exercises", []),
                    "nutritionLogs": bundle.get("nutritionLogs", []),
                },
            )
        except PermissionError:
            self._send_json(400, {"error": "Connect your Fitbit / Google Health account first."})
        except (urllib.error.URLError, OSError, ValueError, RuntimeError):
            logger.exception("Google Health API sync failed")
            self._send_json(502, {"error": "Could not reach Google Health API. Please try again."})

    def _handle_google_health_disconnect(self, data: dict) -> None:
        clear_metrics = bool(data.get("clearMetrics", False))
        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                conn.execute("DELETE FROM google_health_auth")
                if clear_metrics:
                    conn.execute("DELETE FROM health_daily_metrics")
                    conn.execute("DELETE FROM health_exercises")
                    conn.execute("DELETE FROM health_nutrition_logs")
                conn.commit()
                _save_snapshot(conn)
                state_data = _read_state_from_conn(conn)
            finally:
                conn.close()
        self._send_json(
            200,
            {
                "ok": True,
                "metrics": state_data.get("healthMetrics", []),
                "exercises": state_data.get("healthExercises", []),
                "nutritionLogs": state_data.get("healthNutritionLogs", []),
            },
        )

    def do_GET(self) -> None:
        client_ip = self.client_address[0] if self.client_address else "unknown"
        if not check_rate_limit(client_ip):
            self._send_json(429, {"error": "Too many requests. Please slow down."})
            return

        parsed = urlparse(self.path)
        route = parsed.path

        signed_session, csrf_token, is_new_session = self._get_or_create_session()

        if route == "/favicon.ico":
            self.send_response(204)
            self._send_security_headers(is_api=False)
            self.end_headers()
            return

        if route == "/api/health":
            self._send_json(
                200,
                {"status": "ok"},
                signed_session=signed_session,
                is_new_session=is_new_session,
            )
            return

        if route == "/api/state":
            try:
                state = self._fetch_db_state()
                state["csrfToken"] = csrf_token
                self._send_json(
                    200,
                    state,
                    signed_session=signed_session,
                    is_new_session=is_new_session,
                )
            except sqlite3.Error:
                logger.exception("Database error while reading state")
                self._send_json(500, {"error": "Internal server error"})
            return

        if route == "/api/strava/status":
            try:
                payload = self._get_strava_status_payload()
                payload["csrfToken"] = csrf_token
                self._send_json(
                    200,
                    payload,
                    signed_session=signed_session,
                    is_new_session=is_new_session,
                )
            except sqlite3.Error:
                logger.exception("Database error while reading Strava status")
                self._send_json(500, {"error": "Internal server error"})
            return

        if route == "/api/strava/connect":
            self._handle_strava_connect(signed_session, is_new_session)
            return

        if route == "/api/strava/callback":
            self._handle_strava_callback(parsed.query, signed_session)
            return

        if route == "/api/google-health/status":
            try:
                payload = self._get_google_health_status_payload()
                payload["csrfToken"] = csrf_token
                self._send_json(
                    200,
                    payload,
                    signed_session=signed_session,
                    is_new_session=is_new_session,
                )
            except sqlite3.Error:
                logger.exception("Database error while reading Google Health status")
                self._send_json(500, {"error": "Internal server error"})
            return

        if route == "/api/google-health/connect":
            self._handle_google_health_connect(signed_session, is_new_session)
            return

        if route == "/api/google-health/callback":
            self._handle_google_health_callback(parsed.query, signed_session)
            return

        # Serve static files safely
        self._serve_static(route, signed_session, is_new_session)

    def do_POST(self) -> None:
        client_ip = self.client_address[0] if self.client_address else "unknown"
        if not check_rate_limit(client_ip):
            self._send_json(429, {"error": "Too many requests. Please slow down."})
            return

        signed_session, csrf_token, is_new_session = self._get_or_create_session()
        if is_new_session or not self._validate_csrf(csrf_token):
            self._send_json(
                403,
                {"error": "Invalid or missing CSRF token. Please refresh the page."},
                signed_session=signed_session,
                is_new_session=is_new_session,
            )
            return

        parsed = urlparse(self.path)
        route = parsed.path

        content_length_str = self.headers.get("Content-Length", "0")
        if not content_length_str.isdigit():
            self._send_json(400, {"error": "Invalid Content-Length header"})
            return
        content_length = int(content_length_str)
        max_allowed = MAX_CSV_BODY_BYTES if route == "/api/strava/import-csv" else MAX_BODY_BYTES
        if content_length <= 0 or content_length > max_allowed:
            self._send_json(400, {"error": "Request payload size out of bounds"})
            return

        try:
            raw_body = self.rfile.read(content_length)
            data = json.loads(raw_body.decode("utf-8"))
            if not isinstance(data, dict):
                self._send_json(400, {"error": "JSON object expected"})
                return
        except (ValueError, UnicodeDecodeError):
            self._send_json(400, {"error": "Malformed JSON payload"})
            return

        try:
            if route == "/api/toggle":
                self._handle_toggle(data)
            elif route == "/api/day-batch":
                self._handle_day_batch(data)
            elif route == "/api/note":
                self._handle_note(data)
            elif route == "/api/swap":
                self._handle_swap(data)
            elif route == "/api/sync":
                self._handle_sync(data)
            elif route == "/api/strava/sync":
                self._handle_strava_sync()
            elif route == "/api/strava/import-csv":
                self._handle_strava_import_csv(data)
            elif route == "/api/strava/disconnect":
                self._handle_strava_disconnect(data)
            elif route == "/api/google-health/sync":
                self._handle_google_health_sync(data)
            elif route == "/api/google-health/disconnect":
                self._handle_google_health_disconnect(data)
            else:
                self._send_json(404, {"error": "Endpoint not found"})
        except sqlite3.Error:
            logger.exception("Database operation failed")
            self._send_json(500, {"error": "Internal storage error"})

    # Reject all other HTTP methods explicitly per mandatory security guidelines
    def do_PUT(self) -> None:
        self._send_json(405, {"error": "Method not allowed"})

    def do_DELETE(self) -> None:
        self._send_json(405, {"error": "Method not allowed"})

    def do_PATCH(self) -> None:
        self._send_json(405, {"error": "Method not allowed"})

    def do_HEAD(self) -> None:
        self._send_json(405, {"error": "Method not allowed"})

    def do_OPTIONS(self) -> None:
        self._send_json(405, {"error": "Method not allowed"})

    def _serve_static(
        self, route: str, signed_session: str, is_new_session: bool
    ) -> None:
        """Serve static files with strict path traversal protection."""
        if route in ("/", "/index.html"):
            rel_path = "index.html"
        elif route.startswith("/static/"):
            rel_path = route[len("/static/") :]
        else:
            rel_path = route.lstrip("/")

        # Sanitize filename and enforce directory boundary with trailing os.sep
        safe_parts = [
            p for p in rel_path.split("/") if p and p not in (".", "..")
        ]
        if not safe_parts:
            safe_parts = ["index.html"]
        candidate_path = os.path.realpath(os.path.join(STATIC_DIR, *safe_parts))
        if not candidate_path.startswith(STATIC_DIR + os.sep):
            self._send_json(403, {"error": "Access denied"})
            return

        if not os.path.isfile(candidate_path):
            self._send_json(404, {"error": "File not found"})
            return

        content_type, _ = mimetypes.guess_type(candidate_path)
        if not content_type:
            content_type = "application/octet-stream"
        if content_type.startswith("text/") or content_type in (
            "application/javascript",
            "application/json",
        ):
            content_type += "; charset=utf-8"

        try:
            with open(candidate_path, "rb") as f:
                content = f.read()
        except OSError:
            self._send_json(500, {"error": "Failed to read static asset"})
            return

        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self._send_security_headers(is_api=False)
        if is_new_session:
            self._set_session_cookie(signed_session)
        self.end_headers()
        self.wfile.write(content)

    def _fetch_db_state(self) -> dict:
        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                return _read_state_from_conn(conn)
            finally:
                conn.close()

    def _handle_toggle(self, data: dict) -> None:
        item_id = data.get("itemId")
        completed = data.get("completed")
        updated_at = data.get("updatedAt")

        if not isinstance(item_id, str) or not ITEM_ID_PATTERN.match(item_id):
            self._send_json(400, {"error": "Invalid itemId format"})
            return
        if not isinstance(completed, bool):
            self._send_json(400, {"error": "completed must be a boolean"})
            return
        if not isinstance(updated_at, int) or updated_at < 0:
            updated_at = int(time.time() * 1000)

        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                conn.execute(
                    """
                    INSERT INTO exercise_logs (item_id, completed, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(item_id) DO UPDATE SET
                        completed = excluded.completed,
                        updated_at = excluded.updated_at
                    WHERE excluded.updated_at >= exercise_logs.updated_at
                    """,
                    (item_id, 1 if completed else 0, updated_at),
                )
                conn.commit()
                _save_snapshot(conn)
            finally:
                conn.close()

        self._send_json(
            200,
            {"ok": True, "itemId": item_id, "completed": completed, "updatedAt": updated_at},
        )

    def _handle_day_batch(self, data: dict) -> None:
        items = data.get("items")
        if not isinstance(items, list) or len(items) > 50:
            self._send_json(400, {"error": "Invalid items batch"})
            return

        validated_rows = []
        now_ms = int(time.time() * 1000)
        for entry in items:
            if not isinstance(entry, dict):
                self._send_json(400, {"error": "Each item must be an object"})
                return
            item_id = entry.get("itemId")
            completed = entry.get("completed")
            updated_at = entry.get("updatedAt", now_ms)
            if not isinstance(item_id, str) or not ITEM_ID_PATTERN.match(item_id):
                self._send_json(400, {"error": "Invalid itemId in batch"})
                return
            if not isinstance(completed, bool):
                self._send_json(400, {"error": "Invalid completed flag in batch"})
                return
            if not isinstance(updated_at, int) or updated_at < 0:
                updated_at = now_ms
            validated_rows.append((item_id, 1 if completed else 0, updated_at))

        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                conn.executemany(
                    """
                    INSERT INTO exercise_logs (item_id, completed, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(item_id) DO UPDATE SET
                        completed = excluded.completed,
                        updated_at = excluded.updated_at
                    WHERE excluded.updated_at >= exercise_logs.updated_at
                    """,
                    validated_rows,
                )
                conn.commit()
                _save_snapshot(conn)
            finally:
                conn.close()

        self._send_json(200, {"ok": True, "count": len(validated_rows)})

    def _handle_note(self, data: dict) -> None:
        day_id = data.get("dayId")
        note = data.get("note")
        updated_at = data.get("updatedAt")

        if not isinstance(day_id, str) or not DAY_ID_PATTERN.match(day_id):
            self._send_json(400, {"error": "Invalid dayId format"})
            return
        if not isinstance(note, str) or len(note) > MAX_NOTE_LENGTH:
            self._send_json(400, {"error": "Note must be a string up to 500 chars"})
            return
        if not isinstance(updated_at, int) or updated_at < 0:
            updated_at = int(time.time() * 1000)

        clean_note = note.strip()
        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                conn.execute(
                    """
                    INSERT INTO day_notes (day_id, note, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(day_id) DO UPDATE SET
                        note = excluded.note,
                        updated_at = excluded.updated_at
                    WHERE excluded.updated_at >= day_notes.updated_at
                    """,
                    (day_id, clean_note, updated_at),
                )
                conn.commit()
                _save_snapshot(conn)
            finally:
                conn.close()

        self._send_json(
            200,
            {"ok": True, "dayId": day_id, "note": clean_note, "updatedAt": updated_at},
        )

    def _handle_swap(self, data: dict) -> None:
        week_id = data.get("weekId")
        order = data.get("order")
        updated_at = data.get("updatedAt")

        if not isinstance(week_id, str) or not WEEK_ID_PATTERN.match(week_id):
            self._send_json(400, {"error": "Invalid weekId format"})
            return
        if not is_valid_day_order(order):
            self._send_json(
                400,
                {"error": "order must be a 7-day permutation within the same week"},
            )
            return
        if not isinstance(updated_at, int) or isinstance(updated_at, bool) or updated_at < 0:
            updated_at = int(time.time() * 1000)

        serialized_order = json.dumps(order)
        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                conn.execute(
                    """
                    INSERT INTO week_swaps (week_id, day_order, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(week_id) DO UPDATE SET
                        day_order = excluded.day_order,
                        updated_at = excluded.updated_at
                    WHERE excluded.updated_at >= week_swaps.updated_at
                    """,
                    (week_id, serialized_order, updated_at),
                )
                conn.commit()
                _save_snapshot(conn)
            finally:
                conn.close()

        self._send_json(
            200,
            {"ok": True, "weekId": week_id, "order": order, "updatedAt": updated_at},
        )

    def _handle_sync(self, data: dict) -> None:
        """Synchronize client localStorage state with server SQLite database."""
        client_logs = data.get("logs", {})
        client_notes = data.get("notes", {})
        client_swaps = data.get("swaps", {})
        if (
            not isinstance(client_logs, dict)
            or not isinstance(client_notes, dict)
            or not isinstance(client_swaps, dict)
        ):
            self._send_json(400, {"error": "Invalid sync payload structure"})
            return

        log_rows = []
        for item_id, meta in list(client_logs.items())[:1000]:
            if not isinstance(item_id, str) or not ITEM_ID_PATTERN.match(item_id):
                continue
            if not isinstance(meta, dict):
                continue
            completed = meta.get("completed")
            updated_at = meta.get("updatedAt")
            if isinstance(completed, bool) and isinstance(updated_at, int) and updated_at >= 0:
                log_rows.append((item_id, 1 if completed else 0, updated_at))

        note_rows = []
        for day_id, meta in list(client_notes.items())[:100]:
            if not isinstance(day_id, str) or not DAY_ID_PATTERN.match(day_id):
                continue
            if not isinstance(meta, dict):
                continue
            note = meta.get("note")
            updated_at = meta.get("updatedAt")
            if (
                isinstance(note, str)
                and len(note) <= MAX_NOTE_LENGTH
                and isinstance(updated_at, int)
                and updated_at >= 0
            ):
                note_rows.append((day_id, note.strip(), updated_at))

        swap_rows = []
        for week_id, meta in list(client_swaps.items())[:20]:
            if not isinstance(week_id, str) or not WEEK_ID_PATTERN.match(week_id):
                continue
            if not isinstance(meta, dict):
                continue
            order = meta.get("order")
            updated_at = meta.get("updatedAt")
            if (
                is_valid_day_order(order)
                and isinstance(updated_at, int)
                and not isinstance(updated_at, bool)
                and updated_at >= 0
            ):
                swap_rows.append((week_id, json.dumps(order), updated_at))

        with _db_lock:
            conn = sqlite3.connect(DB_PATH)
            try:
                if log_rows:
                    conn.executemany(
                        """
                        INSERT INTO exercise_logs (item_id, completed, updated_at)
                        VALUES (?, ?, ?)
                        ON CONFLICT(item_id) DO UPDATE SET
                            completed = excluded.completed,
                            updated_at = excluded.updated_at
                        WHERE excluded.updated_at >= exercise_logs.updated_at
                        """,
                        log_rows,
                    )
                if note_rows:
                    conn.executemany(
                        """
                        INSERT INTO day_notes (day_id, note, updated_at)
                        VALUES (?, ?, ?)
                        ON CONFLICT(day_id) DO UPDATE SET
                            note = excluded.note,
                            updated_at = excluded.updated_at
                        WHERE excluded.updated_at >= day_notes.updated_at
                        """,
                        note_rows,
                    )
                if swap_rows:
                    conn.executemany(
                        """
                        INSERT INTO week_swaps (week_id, day_order, updated_at)
                        VALUES (?, ?, ?)
                        ON CONFLICT(week_id) DO UPDATE SET
                            day_order = excluded.day_order,
                            updated_at = excluded.updated_at
                        WHERE excluded.updated_at >= week_swaps.updated_at
                        """,
                        swap_rows,
                    )
                conn.commit()
                if log_rows or note_rows or swap_rows:
                    _save_snapshot(conn)
                merged_state = _read_state_from_conn(conn)
            finally:
                conn.close()

        self._send_json(200, merged_state)


def run_server() -> None:
    init_db()
    # Bind to 127.0.0.1 by default for local testing security; allow HOST env var for Cloud Run container
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8080"))
    server = ThreadingHTTPServer((host, port), TrackerRequestHandler)
    logger.info("Target Half Marathon Tracker listening on http://%s:%d", host, port)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        logger.info("Shutting down server...")
        server.server_close()


if __name__ == "__main__":
    run_server()
