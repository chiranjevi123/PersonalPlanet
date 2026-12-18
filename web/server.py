"""Personal Planet web server: static hosting plus shared-globe API.

Run from the repository root:

    python web/server.py --port 8000

Only the Python standard library is used. Shared globes are stored in a
local SQLite database (web/data/personal-planet.sqlite3 by default).
Membership is token based: the creator receives an owner token, and every
member receives their own member token when they join. Tokens are stored
hashed. Members choose a city-level pin themselves; there is no GPS and
no live location tracking anywhere in this API.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import secrets
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent
WEB_ROOT = Path(__file__).resolve().parent
# The database deliberately lives outside the static web root so it can never
# be downloaded through the asset server.
DEFAULT_DB = ROOT / "var" / "personal-planet.sqlite3"
COUNTRY_CENTROIDS_FILE = WEB_ROOT / "country-centroids.json"

# Only these file types may be served from disk. Source files, SQLite
# databases, backups, dotfiles, and everything else are rejected.
STATIC_SUFFIXES = {
    ".html",
    ".css",
    ".js",
    ".mjs",
    ".json",
    ".webmanifest",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".svg",
    ".ico",
    ".woff2",
    ".task",
    ".wasm",
    ".shp",
}


def _now_ms() -> int:
    return int(time.time() * 1000)


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _new_id() -> str:
    return uuid.uuid4().hex[:16]


def _new_code() -> str:
    return secrets.token_urlsafe(9).replace("-", "").replace("_", "")[:12]


def load_cities() -> dict:
    """Parse the web city list into {\"Name|Country\": {...}} from cities.js."""
    cities = {}
    text = (WEB_ROOT / "cities.js").read_text(encoding="utf-8")
    pattern = re.compile(
        r'name:\s*"([^"]+)",\s*country:\s*"([^"]+)".*?latitude:\s*(-?[\d.]+),\s*longitude:\s*(-?[\d.]+)'
    )
    for match in pattern.finditer(text):
        name, country, latitude, longitude = match.groups()
        cities[f"{name}|{country}"] = {
            "name": name,
            "country": country,
            "latitude": float(latitude),
            "longitude": float(longitude),
        }
    return cities


def load_country_centroids() -> dict:
    """Load country-level centroids used for privacy-preserving region pins.

    Region mode must never derive a location from the member's chosen city,
    otherwise a country with a single city in our catalogue would reveal that
    exact city. The centroids are geographic centres of the country itself.
    """
    try:
        payload = json.loads(COUNTRY_CENTROIDS_FILE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    centroids = {}
    for country, value in payload.items():
        if isinstance(value, dict):
            latitude, longitude = value.get("latitude"), value.get("longitude")
        elif isinstance(value, (list, tuple)) and len(value) == 2:
            latitude, longitude = value
        else:
            continue
        try:
            centroids[str(country)] = (float(latitude), float(longitude))
        except (TypeError, ValueError):
            continue
    return centroids


class ApiError(ValueError):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


class RateLimiter:
    """Small in-memory sliding-window limiter for unauthenticated endpoints."""

    def __init__(self, limit=15, window_seconds=60):
        self.limit = limit
        self.window = window_seconds
        self._hits = {}
        self._lock = threading.Lock()

    def check(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            if len(self._hits) > 4096:
                # Drop keys whose hits have all aged out so long-running
                # servers do not accumulate one list per seen IP forever.
                for stale_key in list(self._hits):
                    recent = [m for m in self._hits[stale_key] if now - m < self.window]
                    if recent:
                        self._hits[stale_key] = recent
                    else:
                        del self._hits[stale_key]
            hits = self._hits.setdefault(key, [])
            hits[:] = [moment for moment in hits if now - moment < self.window]
            if len(hits) >= self.limit:
                return False
            hits.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


def sanitize_for_log(path: str) -> str:
    """Route shape only — never log tokens, invite codes, or query strings."""
    parsed = urlparse(path)
    parts = [part for part in parsed.path.split("/") if part]
    if len(parts) >= 3 and parts[0] == "api" and parts[1] == "globes":
        tail = parts[3] if len(parts) > 3 else ""
        return f"/api/globes/{{id}}{'/' + tail if tail else ''}"
    return parsed.path if parsed.path.startswith("/web") or parsed.path in {"/", "/assets", "/models"} else "/static"


class GlobeStore:
    """SQLite-backed shared-globe store. Safe to use from request threads."""

    VALID_MODES = {"city", "region", "paused"}

    def __init__(
        self,
        db_path: Path,
        cities: dict | None = None,
        invite_ttl_hours: int = 168,
        max_members: int = 50,
    ):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.cities = cities if cities is not None else load_cities()
        self.country_centroids = load_country_centroids()
        self.max_members = max(1, int(max_members))
        # 0 = never expire; negative values produce an already-expired invite
        # (useful for testing and for deliberately invalidating a link).
        self.invite_ttl_hours = int(invite_ttl_hours)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.db_path)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA busy_timeout=5000")
        connection.execute("PRAGMA synchronous=NORMAL")
        return connection

    @contextmanager
    def _session(self):
        connection = self._connect()
        try:
            yield connection
            connection.commit()
        except BaseException:
            connection.rollback()
            raise
        finally:
            connection.close()

    def _init_schema(self) -> None:
        with self._session() as connection:
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS globes (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    invite_code TEXT NOT NULL UNIQUE,
                    owner_token_hash TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    invite_expires_at INTEGER
                );
                CREATE TABLE IF NOT EXISTS members (
                    id TEXT PRIMARY KEY,
                    globe_id TEXT NOT NULL REFERENCES globes(id) ON DELETE CASCADE,
                    name TEXT NOT NULL,
                    city_key TEXT NOT NULL,
                    mode TEXT NOT NULL DEFAULT 'city',
                    token_hash TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_members_globe ON members(globe_id);
                CREATE INDEX IF NOT EXISTS idx_members_token ON members(globe_id, token_hash);
                """
            )
            # Lightweight migration for databases created by earlier versions.
            columns = {row["name"] for row in connection.execute("PRAGMA table_info(globes)")}
            if "invite_expires_at" not in columns:
                connection.execute("ALTER TABLE globes ADD COLUMN invite_expires_at INTEGER")

    def _invite_expiry(self, now: int) -> int | None:
        if not self.invite_ttl_hours:
            return None
        return now + int(self.invite_ttl_hours * 3600 * 1000)

    def _check_invite(self, globe: sqlite3.Row, code: str) -> None:
        if not code or code != globe["invite_code"]:
            raise ApiError("Invalid invite code.", 401)
        expires_at = globe["invite_expires_at"] if "invite_expires_at" in globe.keys() else None
        if expires_at is not None and _now_ms() > expires_at:
            raise ApiError("This invite link has expired. Ask the globe owner for a new one.", 410)

    # -- validation / public views -------------------------------------------------
    def _validate_city(self, city_key: str) -> dict:
        city = self.cities.get(city_key or "")
        if not city:
            raise ApiError("Unknown city. Choose a city from the list.", 400)
        return city

    def _validate_mode(self, mode: str) -> str:
        mode = str(mode or "city").strip()
        if mode not in self.VALID_MODES:
            raise ApiError("Mode must be city, region, or paused.", 400)
        return mode

    def _region_centroid(self, country: str) -> tuple[float, float] | None:
        # Country-level centre, never an average of the city catalogue.
        return self.country_centroids.get(country)

    def _public_member(self, row: sqlite3.Row) -> dict:
        city = self.cities.get(row["city_key"], {})
        country = city.get("country")
        member = {
            "id": row["id"],
            "name": row["name"],
            "mode": row["mode"],
            "updatedAt": row["updated_at"],
            "cityKey": None,
            "region": None,
            "latitude": None,
            "longitude": None,
        }
        if row["mode"] == "city" and city:
            member.update(
                cityKey=row["city_key"],
                region=country,
                latitude=city["latitude"],
                longitude=city["longitude"],
            )
        elif row["mode"] == "region" and country:
            member.update(region=country)
            centroid = self._region_centroid(country)
            if centroid is not None:
                member.update(latitude=centroid[0], longitude=centroid[1])
        return member

    def _get_globe_row(self, connection, globe_id: str) -> sqlite3.Row:
        row = connection.execute(
            "SELECT * FROM globes WHERE id = ?", (globe_id,)
        ).fetchone()
        if not row:
            raise ApiError("Shared globe not found.", 404)
        return row

    def _member_rows(self, connection, globe_id: str):
        return connection.execute(
            "SELECT * FROM members WHERE globe_id = ? ORDER BY created_at ASC",
            (globe_id,),
        ).fetchall()

    def _authenticate_member(self, connection, globe_id, member_id, token) -> sqlite3.Row:
        row = connection.execute(
            "SELECT * FROM members WHERE id = ? AND globe_id = ?",
            (member_id, globe_id),
        ).fetchone()
        if not row or not token or _hash_token(token) != row["token_hash"]:
            raise ApiError("Invalid member token.", 401)
        return row

    def _authenticate_any(self, connection, globe_id, token) -> tuple[sqlite3.Row, str]:
        globe = self._get_globe_row(connection, globe_id)
        if token and _hash_token(token) == globe["owner_token_hash"]:
            return globe, "owner"
        member = connection.execute(
            "SELECT * FROM members WHERE globe_id = ? AND token_hash = ?",
            (globe_id, _hash_token(token or "")),
        ).fetchone()
        if member:
            return globe, "member"
        raise ApiError("Invalid access token.", 401)

    # -- operations -------------------------------------------------------------
    def create_globe(self, name, owner_name=None, owner_city_key=None, owner_mode="city"):
        name = str(name or "").strip()[:80]
        if not name:
            raise ApiError("Globe name is required.", 400)
        globe_id = _new_id()
        invite_code = _new_code()
        owner_token = secrets.token_urlsafe(32)
        now = _now_ms()
        owner_member = None

        with self._session() as connection:
            connection.execute(
                """INSERT INTO globes (id, name, invite_code, owner_token_hash, created_at, invite_expires_at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (globe_id, name, invite_code, _hash_token(owner_token), now, self._invite_expiry(now)),
            )
            if owner_name and owner_city_key:
                self._validate_city(owner_city_key)
                mode = self._validate_mode(owner_mode)
                member_id = _new_id()
                member_token = secrets.token_urlsafe(32)
                connection.execute(
                    """
                    INSERT INTO members (id, globe_id, name, city_key, mode, token_hash, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        member_id,
                        globe_id,
                        str(owner_name).strip()[:48],
                        owner_city_key,
                        mode,
                        _hash_token(member_token),
                        now,
                        now,
                    ),
                )
                owner_member = {"id": member_id, "token": member_token}

        return {
            "id": globe_id,
            "name": name,
            "inviteCode": invite_code,
            "ownerToken": owner_token,
            "ownerMember": owner_member,
            "createdAt": now,
        }

    def preview_globe(self, globe_id: str, invite_code: str) -> dict:
        with self._session() as connection:
            globe = self._get_globe_row(connection, globe_id)
            self._check_invite(globe, invite_code)
            count = connection.execute(
                "SELECT COUNT(*) AS n FROM members WHERE globe_id = ?", (globe_id,)
            ).fetchone()["n"]
            return {"id": globe["id"], "name": globe["name"], "memberCount": count}

    def join_globe(self, globe_id, invite_code, name, city_key, mode="city"):
        name = str(name or "").strip()[:48]
        if not name:
            raise ApiError("Display name is required.", 400)
        self._validate_city(city_key)
        mode = self._validate_mode(mode)
        member_id = _new_id()
        member_token = secrets.token_urlsafe(32)
        now = _now_ms()
        with self._session() as connection:
            globe = self._get_globe_row(connection, globe_id)
            self._check_invite(globe, invite_code)
            count = connection.execute(
                "SELECT COUNT(*) AS n FROM members WHERE globe_id = ?", (globe_id,)
            ).fetchone()["n"]
            if count >= self.max_members:
                raise ApiError("This globe is full.", 409)
            connection.execute(
                """
                INSERT INTO members (id, globe_id, name, city_key, mode, token_hash, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (member_id, globe_id, name, city_key, mode, _hash_token(member_token), now, now),
            )
        return {
            "memberId": member_id,
            "memberToken": member_token,
            "globe": self.get_globe(globe_id, member_token),
        }

    def get_globe(self, globe_id: str, token: str) -> dict:
        with self._session() as connection:
            globe, role = self._authenticate_any(connection, globe_id, token)
            members = [self._public_member(row) for row in self._member_rows(connection, globe_id)]
            result = {
                "id": globe["id"],
                "name": globe["name"],
                "role": role,
                "members": members,
                "createdAt": globe["created_at"],
            }
            if role == "owner":
                result["inviteCode"] = globe["invite_code"]
                expires_at = globe["invite_expires_at"] if "invite_expires_at" in globe.keys() else None
                result["inviteExpiresAt"] = expires_at
            return result

    def update_member(self, globe_id, member_id, token, *, name=None, city_key=None, mode=None):
        with self._session() as connection:
            self._get_globe_row(connection, globe_id)
            row = self._authenticate_member(connection, globe_id, member_id, token)
            new_name = row["name"] if name is None else str(name).strip()[:48]
            if not new_name:
                raise ApiError("Display name is required.", 400)
            new_city = row["city_key"] if city_key is None else city_key
            if city_key is not None:
                self._validate_city(city_key)
            new_mode = row["mode"] if mode is None else self._validate_mode(mode)
            connection.execute(
                "UPDATE members SET name = ?, city_key = ?, mode = ?, updated_at = ? WHERE id = ?",
                (new_name, new_city, new_mode, _now_ms(), member_id),
            )
        return self.get_globe(globe_id, token)

    def leave_globe(self, globe_id: str, member_id: str, token: str) -> dict:
        """A member removes their own pin; the globe owner can remove any pin."""
        with self._session() as connection:
            globe = self._get_globe_row(connection, globe_id)
            if token and _hash_token(token) == globe["owner_token_hash"]:
                row = connection.execute(
                    "SELECT id FROM members WHERE id = ? AND globe_id = ?",
                    (member_id, globe_id),
                ).fetchone()
                if not row:
                    raise ApiError("Member not found.", 404)
                connection.execute("DELETE FROM members WHERE id = ?", (member_id,))
                return {"ok": True, "removed": True}
            self._authenticate_member(connection, globe_id, member_id, token)
            connection.execute("DELETE FROM members WHERE id = ?", (member_id,))
        return {"ok": True, "removed": True}

    def health(self) -> dict:
        with self._session() as connection:
            connection.execute("SELECT 1").fetchone()
        return {"status": "ok", "database": "ok"}

    def rotate_invite(self, globe_id: str, token: str) -> dict:
        invite_code = _new_code()
        with self._session() as connection:
            globe = self._get_globe_row(connection, globe_id)
            if not token or _hash_token(token) != globe["owner_token_hash"]:
                raise ApiError("Only the globe owner can rotate the invite.", 401)
            connection.execute(
                "UPDATE globes SET invite_code = ?, invite_expires_at = ? WHERE id = ?",
                (invite_code, self._invite_expiry(_now_ms()), globe_id),
            )
        return {"inviteCode": invite_code}

    def rotate_member_token(self, globe_id, member_id, token) -> dict:
        """Issue a fresh member token (e.g. after a device change)."""
        new_token = secrets.token_urlsafe(32)
        with self._session() as connection:
            self._get_globe_row(connection, globe_id)
            self._authenticate_member(connection, globe_id, member_id, token)
            connection.execute(
                "UPDATE members SET token_hash = ?, updated_at = ? WHERE id = ?",
                (_hash_token(new_token), _now_ms(), member_id),
            )
        return {"memberToken": new_token, "memberId": member_id}

    def export_member_data(self, globe_id, member_id, token) -> dict:
        """Return only the requesting member's own data — never other members."""
        with self._session() as connection:
            globe = self._get_globe_row(connection, globe_id)
            row = self._authenticate_member(connection, globe_id, member_id, token)
            return {
                "type": "personal-planet-shared-globe-member",
                "exportedAt": _now_ms(),
                "globe": {"id": globe["id"], "name": globe["name"]},
                "member": {
                    "id": row["id"],
                    "name": row["name"],
                    "cityKey": row["city_key"],
                    "mode": row["mode"],
                    "createdAt": row["created_at"],
                    "updatedAt": row["updated_at"],
                    "note": "City-level pin chosen by the member. No GPS or live location data is stored.",
                },
            }

    def delete_globe(self, globe_id: str, token: str) -> dict:
        """Owner-only hard delete; member rows cascade via foreign keys."""
        with self._session() as connection:
            globe = self._get_globe_row(connection, globe_id)
            if not token or _hash_token(token) != globe["owner_token_hash"]:
                raise ApiError("Only the globe owner can delete this globe.", 401)
            connection.execute("DELETE FROM globes WHERE id = ?", (globe_id,))
        return {"ok": True}


CONTENT_SECURITY_POLICY = (
    "default-src 'self'; "
    "script-src 'self' 'wasm-unsafe-eval'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; "
    "media-src 'self' blob:; "
    "font-src 'self'; "
    "connect-src 'self' https://api.open-meteo.com https://air-quality-api.open-meteo.com "
    "https://earthquake.usgs.gov https://eonet.gsfc.nasa.gov blob:; "
    "worker-src 'self' blob:; "
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
)


def make_handler(
    store: GlobeStore,
    limiter: RateLimiter | None = None,
    create_limiter: RateLimiter | None = None,
    read_limiter: RateLimiter | None = None,
    web_root: Path = WEB_ROOT,
    root: Path = ROOT,
):
    class Handler(BaseHTTPRequestHandler):
        server_version = "PersonalPlanet/1.1"

        def log_message(self, format, *args):  # noqa: A002 - stdlib signature
            return

        def log_request(self, code="-", size="-"):
            # Safe access log: route shape only — never tokens, invite codes,
            # query strings, member IDs, or request bodies.
            print(f"{getattr(self, 'command', '?')} {sanitize_for_log(self.path)} {code}", flush=True)

        def _client_key(self) -> str:
            return self.client_address[0] if self.client_address else "unknown"

        def _rate_check(self, active: RateLimiter | None = None) -> None:
            selected = active if active is not None else limiter
            if selected and not selected.check(self._client_key()):
                raise ApiError("Too many attempts. Please wait a moment and try again.", 429)

        def _security_headers(self) -> None:
            self.send_header("Content-Security-Policy", CONTENT_SECURITY_POLICY)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header(
                "Permissions-Policy",
                "camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
            )
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")

        def _send_json(self, payload, status=200):
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Request-Id", getattr(self, "_request_id", "unknown"))
            self._security_headers()
            self.end_headers()
            self.wfile.write(body)

        def _send_error_json(self, error):
            status = getattr(error, "status", 400)
            self._send_json({"error": str(error)}, status=status)

        def _send_internal_error(self, error):
            request_id = getattr(self, "_request_id", "unknown")
            print(
                f"ERROR rid={request_id} {type(error).__name__} {sanitize_for_log(self.path)}",
                flush=True,
            )
            try:
                self._send_json(
                    {"error": "Internal server error.", "requestId": request_id},
                    status=500,
                )
            except Exception:
                pass

        def _read_body(self) -> dict:
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError as exc:
                raise ApiError("Invalid Content-Length.", 400) from exc
            if length <= 0:
                return {}
            if length > 64 * 1024:
                raise ApiError("Request body too large.", 413)
            raw = self.rfile.read(length)
            try:
                payload = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise ApiError("Invalid JSON body.", 400) from exc
            return payload if isinstance(payload, dict) else {}

        def _token(self) -> str:
            return self.headers.get("X-Globe-Token") or ""

        def do_GET(self):
            self._request_id = uuid.uuid4().hex[:12]
            parsed = urlparse(self.path)
            path = parsed.path
            try:
                if path == "/healthz":
                    try:
                        payload = store.health()
                        payload["time"] = _now_ms()
                        self._send_json(payload)
                    except Exception:
                        self._send_json(
                            {"status": "error", "database": "unavailable"},
                            status=503,
                        )
                    return
                parts = [part for part in path.split("/") if part]
                if len(parts) == 3 and parts[0] == "api" and parts[1] == "globes":
                    self._rate_check(read_limiter)
                    self._send_json(store.get_globe(unquote(parts[2]), self._token()))
                    return
                if len(parts) == 4 and parts[0] == "api" and parts[1] == "globes" and parts[3] == "preview":
                    self._rate_check()
                    code = (parse_qs(parsed.query).get("code") or [""])[0]
                    self._send_json(store.preview_globe(unquote(parts[2]), code))
                    return
                if (len(parts) == 6 and parts[:2] == ["api", "globes"] and parts[3] == "members"
                        and parts[5] == "export"):
                    self._rate_check(read_limiter)
                    self._send_json(
                        store.export_member_data(unquote(parts[2]), unquote(parts[4]), self._token())
                    )
                    return
                self._serve_static(path)
            except ApiError as error:
                self._send_error_json(error)
            except BrokenPipeError:
                pass
            except Exception as error:
                self._send_internal_error(error)

        def do_POST(self):
            self._request_id = uuid.uuid4().hex[:12]
            parsed = urlparse(self.path)
            parts = [part for part in parsed.path.split("/") if part]
            try:
                body = self._read_body()
                if parts == ["api", "globes"]:
                    self._rate_check(create_limiter)
                    result = store.create_globe(
                        body.get("name"),
                        owner_name=body.get("ownerName"),
                        owner_city_key=body.get("ownerCityKey"),
                        owner_mode=body.get("ownerMode") or "city",
                    )
                    self._send_json(result, status=201)
                    return
                if len(parts) == 4 and parts[:2] == ["api", "globes"] and parts[3] == "join":
                    self._rate_check()
                    result = store.join_globe(
                        unquote(parts[2]),
                        body.get("inviteCode"),
                        body.get("name"),
                        body.get("cityKey"),
                        body.get("mode") or "city",
                    )
                    self._send_json(result, status=201)
                    return
                if len(parts) == 4 and parts[:2] == ["api", "globes"] and parts[3] == "rotate-invite":
                    self._send_json(store.rotate_invite(unquote(parts[2]), self._token()))
                    return
                if (len(parts) == 6 and parts[:2] == ["api", "globes"] and parts[3] == "members"
                        and parts[5] == "rotate-token"):
                    self._send_json(
                        store.rotate_member_token(unquote(parts[2]), unquote(parts[4]), self._token())
                    )
                    return
                raise ApiError("API route not found.", 404)
            except ApiError as error:
                self._send_error_json(error)
            except BrokenPipeError:
                pass
            except Exception as error:
                self._send_internal_error(error)

        def do_PATCH(self):
            self._request_id = uuid.uuid4().hex[:12]
            parts = [part for part in urlparse(self.path).path.split("/") if part]
            try:
                body = self._read_body()
                if len(parts) == 5 and parts[:2] == ["api", "globes"] and parts[3] == "members":
                    result = store.update_member(
                        unquote(parts[2]),
                        unquote(parts[4]),
                        self._token(),
                        name=body.get("name"),
                        city_key=body.get("cityKey"),
                        mode=body.get("mode"),
                    )
                    self._send_json(result)
                    return
                raise ApiError("API route not found.", 404)
            except ApiError as error:
                self._send_error_json(error)
            except BrokenPipeError:
                pass
            except Exception as error:
                self._send_internal_error(error)

        def do_DELETE(self):
            self._request_id = uuid.uuid4().hex[:12]
            parts = [part for part in urlparse(self.path).path.split("/") if part]
            try:
                if len(parts) == 3 and parts[:2] == ["api", "globes"]:
                    self._send_json(store.delete_globe(unquote(parts[2]), self._token()))
                    return
                if len(parts) == 5 and parts[:2] == ["api", "globes"] and parts[3] == "members":
                    self._send_json(store.leave_globe(unquote(parts[2]), unquote(parts[4]), self._token()))
                    return
                raise ApiError("API route not found.", 404)
            except ApiError as error:
                self._send_error_json(error)
            except BrokenPipeError:
                pass
            except Exception as error:
                self._send_internal_error(error)

        def _serve_static(self, path: str):
            decoded = unquote(path)
            if "\x00" in decoded:
                raise ApiError("File not found.", 404)
            decoded = decoded.replace("\\", "/")
            if decoded in {"/", "", "/web", "/web/"}:
                decoded = "/web/index.html"
            segments = [part for part in decoded.split("/") if part]
            if any(part in {".", ".."} or part.startswith(".") for part in segments):
                raise ApiError("File not found.", 404)

            if decoded.startswith("/web/"):
                relative = decoded.removeprefix("/web/")
                if relative.split("/", 1)[0].lower() == "data":
                    raise ApiError("File not found.", 404)
                target = web_root / relative
                allowed_root = web_root
            elif decoded.startswith("/assets/"):
                target = root / decoded.lstrip("/")
                allowed_root = root / "assets"
            elif decoded.startswith("/models/"):
                target = root / decoded.lstrip("/")
                allowed_root = root / "models"
            else:
                raise ApiError("File not found.", 404)

            try:
                resolved_target = target.resolve()
                resolved_allowed = allowed_root.resolve()
            except OSError as exc:
                raise ApiError("File not found.", 404) from exc
            if not resolved_target.is_relative_to(resolved_allowed):
                raise ApiError("File not found.", 404)
            if resolved_target.suffix.lower() not in STATIC_SUFFIXES:
                raise ApiError("File not found.", 404)
            if not resolved_target.is_file():
                raise ApiError("File not found.", 404)

            content_types = {
                ".html": "text/html; charset=utf-8",
                ".css": "text/css; charset=utf-8",
                ".js": "text/javascript; charset=utf-8",
                ".mjs": "text/javascript; charset=utf-8",
                ".json": "application/json; charset=utf-8",
                ".webmanifest": "application/manifest+json; charset=utf-8",
                ".jpg": "image/jpeg",
                ".jpeg": "image/jpeg",
                ".png": "image/png",
                ".webp": "image/webp",
                ".svg": "image/svg+xml",
                ".ico": "image/x-icon",
                ".woff2": "font/woff2",
                ".task": "application/octet-stream",
                ".wasm": "application/wasm",
                ".shp": "application/octet-stream",
            }
            data = resolved_target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", content_types.get(resolved_target.suffix.lower(), "application/octet-stream"))
            self.send_header("Content-Length", str(len(data)))
            self._security_headers()
            if resolved_target.name in {"sw.js", "index.html", "manifest.webmanifest", "privacy.html", "terms.html"}:
                # Always revalidate the shell so installs and updates pick up changes.
                self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(data)

    return Handler


def main() -> int:
    parser = argparse.ArgumentParser(description="Personal Planet web server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--db", default=str(DEFAULT_DB), help="SQLite database path (kept outside the web root)")
    parser.add_argument(
        "--invite-ttl-hours", type=int, default=168,
        help="Hours an invite link stays valid (0 disables expiry). Default: 168 (7 days).",
    )
    parser.add_argument(
        "--rate-limit", type=int, default=15,
        help="Max unauthenticated preview/join attempts per IP per minute.",
    )
    parser.add_argument(
        "--create-rate-limit", type=int, default=30,
        help="Max shared-globe creations per IP per hour.",
    )
    parser.add_argument(
        "--read-rate-limit", type=int, default=240,
        help="Max authenticated shared-globe reads per IP per minute.",
    )
    parser.add_argument(
        "--max-members", type=int, default=50,
        help="Maximum members per shared globe.",
    )
    parser.add_argument(
        "--web-root", default=str(WEB_ROOT),
        help="Directory containing the web shell (use build/web for the minified build).",
    )
    parser.add_argument(
        "--root", default=str(ROOT),
        help="Directory containing assets/ and models/ (use build for the minified build).",
    )
    args = parser.parse_args()

    store = GlobeStore(
        Path(args.db),
        invite_ttl_hours=args.invite_ttl_hours,
        max_members=args.max_members,
    )
    limiter = RateLimiter(limit=max(1, args.rate_limit))
    create_limiter = RateLimiter(limit=max(1, args.create_rate_limit), window_seconds=3600)
    read_limiter = RateLimiter(limit=max(1, args.read_rate_limit), window_seconds=60)
    server = ThreadingHTTPServer(
        (args.host, args.port),
        make_handler(
            store,
            limiter,
            create_limiter,
            read_limiter,
            web_root=Path(args.web_root),
            root=Path(args.root),
        ),
    )
    print(f"Personal Planet running at http://{args.host}:{args.port}/web/")
    print(f"Web root: {Path(args.web_root)} · Assets root: {Path(args.root)}")
    print(f"Health check: http://{args.host}:{args.port}/healthz")
    print(f"Shared-globe database: {Path(args.db)}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
