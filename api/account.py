import hashlib
import hmac
import json
import os
import re
import secrets
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlparse
from uuid import UUID

import psycopg
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from psycopg.types.json import Jsonb

_hasher = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2, hash_len=32, salt_len=16)
_DEFAULT_LIBRARY = {"continueWatching": [], "wishlist": [], "settings": {}}
_EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,63}$")
_MAX_BODY_BYTES = 1024 * 1024
_SESSION_COOKIE = "nightowl_session"
_SECURE_SESSION_COOKIE = "__Host-nightowl_session"


def _connect():
    database_url = os.environ.get("DATABASE_URL", "").strip()
    if not database_url:
        raise RuntimeError("Account database is not configured")
    return psycopg.connect(database_url, connect_timeout=8)


def _log_storage_error(error):
    # Log only non-secret diagnostics; never log the connection string or error text.
    error_name = type(error).__name__
    sqlstate = getattr(error, "sqlstate", None) or "unavailable"
    print(f"NightOwl account storage failure: {error_name}; SQLSTATE={sqlstate}", flush=True)


def _hash_token(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _safe_days():
    try:
        value = int(os.environ.get("ACCOUNT_SESSION_TTL_DAYS", "30"))
    except ValueError:
        value = 30
    return max(7, min(value, 60))


def _is_secure_request(handler):
    return os.environ.get("VERCEL") == "1" or handler.headers.get("x-forwarded-proto", "").split(",")[0].strip() == "https"


def _cookie_name(handler):
    return _SECURE_SESSION_COOKIE if _is_secure_request(handler) else _SESSION_COOKIE


def _set_session_cookie(handler, token):
    name = _cookie_name(handler)
    age = _safe_days() * 86400
    secure = "; Secure" if _is_secure_request(handler) else ""
    return name + "=" + token + "; Path=/; Max-Age=" + str(age) + "; HttpOnly; SameSite=Lax" + secure


def _clear_session_cookie(handler):
    name = _cookie_name(handler)
    secure = "; Secure" if _is_secure_request(handler) else ""
    return name + "=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax" + secure


def _session_token(handler):
    cookies = SimpleCookie()
    try:
        cookies.load(handler.headers.get("Cookie", ""))
    except Exception:
        return ""
    cookie = cookies.get(_cookie_name(handler))
    return cookie.value if cookie else ""


def _origin_allowed(handler):
    origin = handler.headers.get("Origin", "").rstrip("/")
    if not origin:
        return False
    if handler.headers.get("Sec-Fetch-Site", "").lower() == "cross-site":
        return False

    configured = [item.strip().rstrip("/") for item in os.environ.get("APP_ORIGIN", "").split(",") if item.strip()]
    vercel_url = os.environ.get("VERCEL_URL", "").strip()
    if vercel_url:
        configured.append("https://" + vercel_url)
    if origin in configured:
        return True

    # Trust an exact same-origin host behind Vercel's proxy as well, so a
    # canonical domain or deployment alias does not fail when APP_ORIGIN is
    # configured with a different valid alias.
    host = handler.headers.get("x-forwarded-host") or handler.headers.get("host", "")
    host = host.split(",")[0].strip().lower()
    parsed = urlparse(origin)
    if not host or parsed.netloc.lower() != host:
        return False
    if os.environ.get("VERCEL") == "1":
        return parsed.scheme == "https"
    return parsed.scheme in ("http", "https")

def _read_body(handler):
    try:
        length = int(handler.headers.get("Content-Length", "0"))
    except ValueError:
        raise ValueError("Invalid request size")
    if length < 1 or length > _MAX_BODY_BYTES:
        raise ValueError("Request body is missing or too large")
    try:
        body = json.loads(handler.rfile.read(length).decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ValueError("Invalid JSON")
    if not isinstance(body, dict):
        raise ValueError("Invalid request")
    return body


def _send(handler, status, payload, cookie=None, retry_after=None):
    body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store, max-age=0")
    handler.send_header("Pragma", "no-cache")
    handler.send_header("X-Content-Type-Options", "nosniff")
    if cookie:
        handler.send_header("Set-Cookie", cookie)
    if retry_after:
        handler.send_header("Retry-After", str(retry_after))
    handler.end_headers()
    handler.wfile.write(body)


def _client_ip(handler):
    forwarded = handler.headers.get("x-forwarded-for", "")
    return forwarded.split(",")[0].strip()[:80] or "unknown"


def _consume_auth_limit(conn, email, ip):
    key = hashlib.sha256((email + "|" + ip).encode("utf-8")).hexdigest()
    row = conn.execute(
        """
        INSERT INTO nightowl_account_auth_limits (bucket_hash, attempts, reset_at)
        VALUES (%s, 1, now() + interval '15 minutes')
        ON CONFLICT (bucket_hash) DO UPDATE SET
          attempts = CASE WHEN nightowl_account_auth_limits.reset_at <= now()
                          THEN 1 ELSE nightowl_account_auth_limits.attempts + 1 END,
          reset_at = CASE WHEN nightowl_account_auth_limits.reset_at <= now()
                          THEN now() + interval '15 minutes'
                          ELSE nightowl_account_auth_limits.reset_at END
        RETURNING attempts
        """,
        (key,),
    ).fetchone()
    conn.execute("DELETE FROM nightowl_account_auth_limits WHERE reset_at < now() - interval '1 day'")
    return int(row[0]) <= 8


def _create_session(conn, user_id):
    token = secrets.token_urlsafe(48)
    conn.execute("DELETE FROM nightowl_account_sessions WHERE expires_at < now()")
    conn.execute(
        """
        INSERT INTO nightowl_account_sessions (token_hash, user_id, expires_at)
        VALUES (%s, %s, now() + (%s * interval '1 day'))
        """,
        (_hash_token(token), user_id, _safe_days()),
    )
    return token


def _authenticated_user(conn, handler):
    token = _session_token(handler)
    if not token:
        return None
    row = conn.execute(
        """
        SELECT u.id::text, u.email, u.is_admin
        FROM nightowl_account_sessions s
        JOIN nightowl_account_users u ON u.id = s.user_id
        WHERE s.token_hash = %s AND s.expires_at > now()
        """,
        (_hash_token(token),),
    ).fetchone()
    if not row:
        return None
    conn.execute(
        "UPDATE nightowl_account_sessions SET last_seen_at = now() WHERE token_hash = %s",
        (_hash_token(token),),
    )
    return {"id": row[0], "email": row[1], "isAdmin": bool(row[2])}


def _clean_library(value):
    if not isinstance(value, dict):
        raise ValueError("Invalid account library")
    continue_watching = value.get("continueWatching", [])
    wishlist = value.get("wishlist", [])
    settings = value.get("settings", {})
    if not isinstance(continue_watching, list) or not isinstance(wishlist, list) or not isinstance(settings, dict):
        raise ValueError("Invalid account library")
    clean_continue = [
        item for item in continue_watching[:12]
        if isinstance(item, dict)
        and isinstance(item.get("id"), (str, int))
        and isinstance(item.get("title"), str)
    ]
    clean_wishlist = [
        item for item in wishlist[:500]
        if isinstance(item, dict)
        and isinstance(item.get("id"), (str, int))
        and isinstance(item.get("title"), str)
    ]
    allowed_settings = {
        "accent", "density", "heroInterval", "autoplayHero", "autoplayPlayer",
        "subtitleLanguage", "reduceMotion", "showFilmGrain",
    }
    clean_settings = {key: settings[key] for key in allowed_settings if key in settings}
    cleaned = {
        "continueWatching": clean_continue,
        "wishlist": clean_wishlist,
        "settings": clean_settings,
    }
    if len(json.dumps(cleaned, separators=(",", ":"), ensure_ascii=False).encode("utf-8")) > 800_000:
        raise ValueError("Account library is too large")
    return cleaned


class handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Avoid logging emails, request payloads, or session tokens.
        return

    def do_GET(self):
        try:
            with _connect() as conn:
                user = _authenticated_user(conn, self)
                if not user:
                    _send(self, 401, {"error": "Sign in to access your account."})
                    return
                if parse_qs(urlparse(self.path).query).get("view") == ["signup-requests"]:
                    if not user["isAdmin"]:
                        _send(self, 403, {"error": "Admin access is required."})
                        return
                    rows = conn.execute(
                        """
                        SELECT id::text, email, requested_at
                        FROM nightowl_account_signup_requests
                        ORDER BY requested_at ASC
                        """
                    ).fetchall()
                    requests = [
                        {"id": row[0], "email": row[1], "requestedAt": row[2].isoformat()}
                        for row in rows
                    ]
                    _send(self, 200, {"requests": requests})
                    return
                row = conn.execute(
                    "SELECT library FROM nightowl_account_library WHERE user_id = %s",
                    (user["id"],),
                ).fetchone()
                library = row[0] if row else _DEFAULT_LIBRARY
                _send(self, 200, {"user": user, "library": library})
        except RuntimeError:
            _send(self, 503, {"error": "Account service is not configured."})
        except psycopg.Error as error:
            _log_storage_error(error)
            _send(self, 503, {"error": "Account storage is unavailable."})

    def do_POST(self):
        if not _origin_allowed(self):
            _send(self, 403, {"error": "Request origin was rejected."})
            return
        try:
            body = _read_body(self)
        except ValueError as error:
            _send(self, 400, {"error": str(error)})
            return
        action = body.get("action")
        if action == "logout":
            try:
                token = _session_token(self)
                if token:
                    with _connect() as conn:
                        conn.execute(
                            "DELETE FROM nightowl_account_sessions WHERE token_hash = %s",
                            (_hash_token(token),),
                        )
                _send(self, 200, {"ok": True}, cookie=_clear_session_cookie(self))
            except RuntimeError:
                _send(self, 503, {"error": "Account service is not configured."}, cookie=_clear_session_cookie(self))
            except psycopg.Error as error:
                _log_storage_error(error)
                _send(self, 503, {"error": "Account storage is unavailable."}, cookie=_clear_session_cookie(self))
            return
        if action == "approve_signup":
            raw_request_id = body.get("requestId")
            try:
                request_id = str(UUID(raw_request_id))
            except (TypeError, ValueError, AttributeError):
                _send(self, 400, {"error": "Invalid signup request."})
                return
            try:
                with _connect() as conn:
                    user = _authenticated_user(conn, self)
                    if not user:
                        _send(self, 401, {"error": "Sign in to approve accounts."})
                        return
                    if not user["isAdmin"]:
                        _send(self, 403, {"error": "Admin access is required."})
                        return
                    request = conn.execute(
                        """
                        SELECT email, password_hash
                        FROM nightowl_account_signup_requests
                        WHERE id = %s
                        FOR UPDATE
                        """,
                        (request_id,),
                    ).fetchone()
                    if not request:
                        _send(self, 404, {"error": "Signup request was not found."})
                        return
                    approved = conn.execute(
                        """
                        INSERT INTO nightowl_account_users (email, password_hash)
                        VALUES (%s, %s)
                        ON CONFLICT DO NOTHING
                        RETURNING id::text
                        """,
                        (request[0], request[1]),
                    ).fetchone()
                    if not approved:
                        _send(self, 409, {"error": "An account already exists for this email."})
                        return
                    conn.execute(
                        "INSERT INTO nightowl_account_library (user_id, library) VALUES (%s, %s)",
                        (approved[0], Jsonb(_DEFAULT_LIBRARY)),
                    )
                    conn.execute(
                        "DELETE FROM nightowl_account_signup_requests WHERE id = %s",
                        (request_id,),
                    )
                    _send(self, 200, {"ok": True})
            except RuntimeError:
                _send(self, 503, {"error": "Account service is not configured."})
            except psycopg.Error as error:
                _log_storage_error(error)
                _send(self, 503, {"error": "Account storage is unavailable."})
            return
        if action not in ("register", "login"):
            _send(self, 400, {"error": "Unknown account action."})
            return
        email = body.get("email")
        password = body.get("password")
        if not isinstance(email, str) or not isinstance(password, str):
            _send(self, 400, {"error": "Enter a valid email and password."})
            return
        email = email.strip().casefold()
        if len(email) > 254 or not _EMAIL_RE.fullmatch(email):
            _send(self, 400, {"error": "Enter a valid email address."})
            return
        password_bytes = password.encode("utf-8")
        if len(password_bytes) > 256 or (action == "register" and len(password_bytes) < 12):
            _send(self, 400, {"error": "Use a password between 12 and 256 bytes."})
            return
        try:
            with _connect() as conn:
                if not _consume_auth_limit(conn, email, _client_ip(self)):
                    _send(self, 429, {"error": "Too many attempts. Try again in 15 minutes."}, retry_after=900)
                    return
                if action == "register":
                    active = conn.execute(
                        "SELECT 1 FROM nightowl_account_users WHERE lower(email) = %s",
                        (email,),
                    ).fetchone()
                    if not active:
                        password_hash = _hasher.hash(password)
                        conn.execute(
                            """
                            INSERT INTO nightowl_account_signup_requests (email, password_hash)
                            VALUES (%s, %s)
                            ON CONFLICT DO NOTHING
                            """,
                            (email, password_hash),
                        )
                    _send(
                        self,
                        202,
                        {
                            "pendingApproval": True,
                            "message": "If this email is eligible, the account owner will review the request. You can sign in after approval.",
                        },
                    )
                    return
                user = conn.execute(
                    """
                    SELECT id::text, email, password_hash, is_admin
                    FROM nightowl_account_users
                    WHERE email = %s
                    """,
                    (email,),
                ).fetchone()
                valid = False
                if user:
                    try:
                        valid = _hasher.verify(user[2], password)
                    except (VerifyMismatchError, VerificationError, InvalidHashError):
                        valid = False
                else:
                    # Keep missing-account sign-ins close to the same Argon2 cost.
                    _hasher.hash(secrets.token_urlsafe(24))
                if not valid:
                    _send(self, 401, {"error": "Email or password is incorrect."})
                    return
                if _hasher.check_needs_rehash(user[2]):
                    conn.execute(
                        "UPDATE nightowl_account_users SET password_hash = %s WHERE id = %s",
                        (_hasher.hash(password), user[0]),
                    )
                token = _create_session(conn, user[0])
                _send(self, 200, {"user": {"id": user[0], "email": user[1], "isAdmin": bool(user[3])}}, cookie=_set_session_cookie(self, token))
        except RuntimeError:
            _send(self, 503, {"error": "Account service is not configured."})
        except psycopg.Error as error:
            _log_storage_error(error)
            _send(self, 503, {"error": "Account storage is unavailable."})

    def do_PUT(self):
        if not _origin_allowed(self):
            _send(self, 403, {"error": "Request origin was rejected."})
            return
        try:
            body = _read_body(self)
            library = _clean_library(body.get("library"))
        except ValueError as error:
            _send(self, 400, {"error": str(error)})
            return
        try:
            with _connect() as conn:
                user = _authenticated_user(conn, self)
                if not user:
                    _send(self, 401, {"error": "Sign in to save your account data."})
                    return
                conn.execute(
                    """
                    INSERT INTO nightowl_account_library (user_id, library, updated_at)
                    VALUES (%s, %s, now())
                    ON CONFLICT (user_id) DO UPDATE
                    SET library = EXCLUDED.library, updated_at = now()
                    """,
                    (user["id"], Jsonb(library)),
                )
                _send(self, 200, {"ok": True})
        except RuntimeError:
            _send(self, 503, {"error": "Account service is not configured."})
        except psycopg.Error as error:
            _log_storage_error(error)
            _send(self, 503, {"error": "Account storage is unavailable."})

    def do_DELETE(self):
        self.do_POST()

