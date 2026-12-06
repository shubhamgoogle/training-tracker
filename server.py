#!/usr/bin/env python3
"""Target Half Marathon — 7-Week Training Tracker Backend Server.

Provides a lightweight, zero-dependency HTTP server and SQLite persistence layer
compatible with Google Cloud Run and mobile web browsers.
"""

import collections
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
    r"^(127\.0\.0\.1|localhost)(:\d{1,5})?$|^[a-z0-9-]+\.run\.app$"
)
STRAVA_RUN_SPORTS = frozenset({"run", "trailrun", "trail run", "virtualrun", "virtual run"})
STRAVA_OAUTH_TTL_SEC = 600  # 10-minute OAuth state validity
STRAVA_FETCH_AFTER_EPOCH = int(
    datetime.datetime(2026, 11, 1, 0, 0, tzinfo=datetime.timezone.utc).timestamp()
)


def get_strava_config() -> tuple[str, str]:
    """Read Strava OAuth credentials exclusively from environment variables."""
    client_id = os.environ.get("STRAVA_CLIENT_ID", "").strip()
    client_secret = os.environ.get("STRAVA_CLIENT_SECRET", "").strip()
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
    return {
        "logs": logs,
        "notes": notes,
        "swaps": swaps,
        "stravaActivities": strava_activities,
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


def create_oauth_state(signed_session: str) -> str:
    """Create a short-lived HMAC-signed OAuth state token bound to the user session."""
    nonce = secrets.token_urlsafe(16)
    ts = str(int(time.time()))
    payload = f"{nonce}.{ts}"
    sig = hmac.new(
        SECRET_KEY,
        f"strava_oauth:{signed_session}:{payload}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"{payload}.{sig}"


def verify_oauth_state(signed_session: str, state_token: str) -> bool:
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
        f"strava_oauth:{signed_session}:{nonce}.{ts_str}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(sig, expected)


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
    ctx = ssl.create_default_context()
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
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
        """Log requests without leaking sensitive query parameters or headers."""
        logger.info("%s - %s", self.address_string(), fmt % args)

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
