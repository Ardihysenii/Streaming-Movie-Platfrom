import hashlib
import json
import os
import re
import secrets
import string
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlparse

import psycopg
from psycopg.types.json import Jsonb

_SESSION_COOKIE = "midsnack_session"
_SECURE_SESSION_COOKIE = "__Host-midsnack_session"
_USERNAME_RE = re.compile(r"^[A-Za-z0-9_]{3,24}$")
_MAX_BODY_BYTES = 256 * 1024
_PARTY_ALPHABET = string.ascii_uppercase + string.digits


def _connect():
    database_url = os.environ.get("DATABASE_URL", "").strip()
    if not database_url:
        raise RuntimeError("Account database is not configured")
    return psycopg.connect(database_url, connect_timeout=8)


def _log_storage_error(error):
    error_name = type(error).__name__
    sqlstate = getattr(error, "sqlstate", None) or "unavailable"
    print(f"MidSnack social storage failure: {error_name}; SQLSTATE={sqlstate}", flush=True)


def _hash_token(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _is_secure_request(handler):
    return os.environ.get("VERCEL") == "1" or handler.headers.get("x-forwarded-proto", "").split(",")[0].strip() == "https"


def _cookie_name(handler):
    return _SECURE_SESSION_COOKIE if _is_secure_request(handler) else _SESSION_COOKIE


def _session_token(handler):
    cookies = SimpleCookie()
    try:
        cookies.load(handler.headers.get("Cookie", ""))
    except Exception:
        return ""
    name = _cookie_name(handler)
    cookie = cookies.get(name) or cookies.get(name.replace("midsnack", "nightowl"))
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


def _send(handler, status, payload):
    body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store, max-age=0")
    handler.send_header("Pragma", "no-cache")
    handler.send_header("X-Content-Type-Options", "nosniff")
    handler.end_headers()
    handler.wfile.write(body)


def _authenticated_user(conn, handler):
    token = _session_token(handler)
    if not token:
        return None
    row = conn.execute(
        """
        SELECT u.id::text, u.email, u.username, u.is_admin, u.avatar_color, u.bio
        FROM nightowl_account_sessions s
        JOIN nightowl_account_users u ON u.id = s.user_id
        WHERE s.token_hash = %s AND s.expires_at > now()
        """,
        (_hash_token(token),),
    ).fetchone()
    if not row:
        return None
    return {"id": row[0], "email": row[1], "username": row[2], "isAdmin": bool(row[3]), "avatarColor": row[4], "bio": row[5]}


def _user_public(row):
    return {"id": row[0], "username": row[1]}


def _notify(conn, user_id, kind, payload):
    conn.execute(
        "INSERT INTO nightowl_notifications (user_id, kind, payload) VALUES (%s, %s, %s)",
        (user_id, kind, Jsonb(payload)),
    )


def _clean_title(value):
    if not isinstance(value, dict):
        raise ValueError("Invalid title")
    title = {
        "id": value.get("id"),
        "mediaType": value.get("mediaType") if value.get("mediaType") in ("movie", "tv") else "movie",
        "title": str(value.get("title", ""))[:160],
        "year": value.get("year"),
        "posterUrl": str(value.get("posterUrl") or "")[:500] or None,
        "backdropUrl": str(value.get("backdropUrl") or "")[:500] or None,
    }
    if not isinstance(title["id"], (str, int)):
        raise ValueError("Invalid title id")
    if not title["title"]:
        raise ValueError("Invalid title name")
    if len(json.dumps(title)) > 4000:
        raise ValueError("Title payload is too large")
    return title


def _clean_episode(value):
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ValueError("Invalid episode")
    episode = {
        "season": int(value.get("season") or 1),
        "episode": int(value.get("episode") or 1),
        "name": str(value.get("name", ""))[:160],
    }
    return episode


def _new_party_code(conn):
    for _ in range(10):
        code = "".join(secrets.choice(_PARTY_ALPHABET) for _ in range(6))
        exists = conn.execute("SELECT 1 FROM nightowl_watch_parties WHERE code = %s", (code,)).fetchone()
        if not exists:
            return code
    raise RuntimeError("Could not allocate party code")


class handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    # ------------------------------------------------------------- GET
    def do_GET(self):
        try:
            with _connect() as conn:
                user = _authenticated_user(conn, self)
                if not user:
                    _send(self, 401, {"error": "Sign in to access your account."})
                    return
                query = parse_qs(urlparse(self.path).query)
                if query.get("q"):
                    term = query["q"][0].strip()[:24]
                    rows = conn.execute(
                        """
                        SELECT id::text, username, avatar_color FROM nightowl_account_users
                        WHERE username IS NOT NULL AND id::text <> %s AND username ILIKE %s
                        ORDER BY lower(username) LIMIT 10
                        """,
                        (user["id"], term.replace("%", "") + "%"),
                    ).fetchall()
                    _send(self, 200, {"results": [{"id": row[0], "username": row[1], "avatarColor": row[2]} for row in rows]})
                    return
                if query.get("party"):
                    self._party_state(conn, user, query["party"][0].strip().upper())
                    return
                if query.get("chat"):
                    self._chat_thread(conn, user, query["chat"][0].strip())
                    return
                if query.get("group"):
                    self._group_thread(conn, user, query["group"][0].strip())
                    return
                conn.execute("UPDATE nightowl_account_users SET last_seen_at = now() WHERE id = %s", (user["id"],))
                friends = conn.execute(
                    """
                    SELECT u.id::text, u.username, u.last_seen_at::text,
                           (u.last_seen_at > now() - interval '2 minutes') AS online,
                           (SELECT count(*) FROM nightowl_direct_messages dm
                            WHERE dm.from_user = u.id AND dm.to_user = %s AND dm.read_at IS NULL) AS unread,
                           (SELECT CASE WHEN count(*) = 0 THEN NULL
                                        ELSE round(100.0 * count(*) FILTER (WHERE s.saved) / count(*)) END
                            FROM nightowl_title_suggestions s
                            WHERE s.from_user = u.id AND s.to_user = %s) AS match,
                           u.avatar_color, u.bio, lm.body, lm.created_at::text
                    FROM nightowl_friendships f
                    JOIN nightowl_account_users u
                      ON u.id = CASE WHEN f.user_low::text = %s THEN f.user_high ELSE f.user_low END
                    LEFT JOIN LATERAL (
                      SELECT dm.body, dm.created_at
                      FROM nightowl_direct_messages dm
                      WHERE (dm.from_user = u.id AND dm.to_user::text = %s)
                         OR (dm.from_user::text = %s AND dm.to_user = u.id)
                      ORDER BY dm.created_at DESC LIMIT 1
                    ) lm ON true
                    WHERE f.user_low::text = %s OR f.user_high::text = %s
                    ORDER BY lm.created_at DESC NULLS LAST, lower(u.username)
                    """,
                    (user["id"], user["id"], user["id"], user["id"], user["id"], user["id"], user["id"]),
                ).fetchall()
                suggested_people = conn.execute(
                    """
                    WITH myfriends AS (
                      SELECT CASE WHEN user_low::text = %s THEN user_high::text ELSE user_low::text END AS fid
                      FROM nightowl_friendships
                      WHERE user_low::text = %s OR user_high::text = %s
                    )
                    SELECT u.id::text, u.username, u.avatar_color, count(DISTINCT mf.fid) AS mutual
                    FROM myfriends mf
                    JOIN nightowl_friendships f
                      ON f.user_low::text = mf.fid OR f.user_high::text = mf.fid
                    JOIN nightowl_account_users u
                      ON u.id::text = CASE WHEN f.user_low::text = mf.fid THEN f.user_high::text ELSE f.user_low::text END
                    WHERE u.username IS NOT NULL
                      AND u.id::text <> %s
                      AND u.id::text NOT IN (SELECT fid FROM myfriends)
                    GROUP BY u.id, u.username, u.avatar_color
                    ORDER BY mutual DESC, lower(u.username) LIMIT 6
                    """,
                    (user["id"], user["id"], user["id"], user["id"]),
                ).fetchall()
                groups = conn.execute(
                    """
                    SELECT g.id::text, g.name, g.owner_user::text,
                           (SELECT count(*) FROM nightowl_group_members gm WHERE gm.group_id = g.id)
                    FROM nightowl_groups g
                    JOIN nightowl_group_members m ON m.group_id = g.id AND m.user_id::text = %s
                    ORDER BY g.created_at DESC
                    """,
                    (user["id"],),
                ).fetchall()
                circle_trending = conn.execute(
                    """
                    SELECT s.title->>'title' AS name, count(*) AS hits
                    FROM nightowl_title_suggestions s
                    WHERE s.to_user::text IN (
                      SELECT CASE WHEN f.user_low::text = %s THEN f.user_high::text ELSE f.user_low::text END
                      FROM nightowl_friendships f
                      WHERE f.user_low::text = %s OR f.user_high::text = %s
                    ) AND coalesce(s.title->>'title', '') <> ''
                    GROUP BY 1 ORDER BY hits DESC, name LIMIT 6
                    """,
                    (user["id"], user["id"], user["id"]),
                ).fetchall()
                incoming = conn.execute(
                    """
                    SELECT r.id::text, u.id::text, u.username, r.created_at::text
                    FROM nightowl_friend_requests r
                    JOIN nightowl_account_users u ON u.id = r.from_user
                    WHERE r.to_user::text = %s AND r.status = 'pending'
                    ORDER BY r.created_at DESC
                    """,
                    (user["id"],),
                ).fetchall()
                outgoing = conn.execute(
                    """
                    SELECT r.id::text, u.id::text, u.username, r.created_at::text
                    FROM nightowl_friend_requests r
                    JOIN nightowl_account_users u ON u.id = r.to_user
                    WHERE r.from_user::text = %s AND r.status = 'pending'
                    ORDER BY r.created_at DESC
                    """,
                    (user["id"],),
                ).fetchall()
                suggestions = conn.execute(
                    """
                    SELECT s.id::text, u.username, s.title, s.message, s.seen, s.created_at::text, s.reaction, s.saved
                    FROM nightowl_title_suggestions s
                    JOIN nightowl_account_users u ON u.id = s.from_user
                    WHERE s.to_user::text = %s
                    ORDER BY s.created_at DESC LIMIT 30
                    """,
                    (user["id"],),
                ).fetchall()
                invites = conn.execute(
                    """
                    SELECT i.id::text, p.code, p.title, u.username, i.created_at::text
                    FROM nightowl_party_invites i
                    JOIN nightowl_watch_parties p ON p.id = i.party_id
                    JOIN nightowl_account_users u ON u.id = i.invited_by
                    WHERE i.invited_user::text = %s AND i.status = 'pending' AND p.ended_at IS NULL
                    ORDER BY i.created_at DESC LIMIT 10
                    """,
                    (user["id"],),
                ).fetchall()
                notifications = conn.execute(
                    """
                    SELECT id::text, kind, payload, seen, created_at::text
                    FROM nightowl_notifications
                    WHERE user_id::text = %s
                    ORDER BY created_at DESC LIMIT 30
                    """,
                    (user["id"],),
                ).fetchall()
                parties = conn.execute(
                    """
                    SELECT p.code, p.state, p.title, hu.username, p.created_at::text
                    FROM nightowl_watch_parties p
                    JOIN nightowl_watch_party_members m ON m.party_id = p.id
                    JOIN nightowl_account_users hu ON hu.id = p.host_user
                    WHERE m.user_id::text = %s AND p.ended_at IS NULL
                    ORDER BY p.created_at DESC LIMIT 3
                    """,
                    (user["id"],),
                ).fetchall()
                _send(self, 200, {
                    "user": user,
                    "friends": [
                        {
                            "id": row[0],
                            "username": row[1],
                            "lastSeenAt": row[2],
                            "online": bool(row[3]),
                            "unread": int(row[4]),
                            "match": int(row[5]) if row[5] is not None else None,
                            "avatarColor": row[6],
                            "bio": row[7],
                            "lastMessage": row[8],
                            "lastAt": row[9],
                        }
                        for row in friends
                    ],
                    "suggestedPeople": [
                        {"id": p[0], "username": p[1], "avatarColor": p[2], "mutual": int(p[3])}
                        for p in suggested_people
                    ],
                    "groups": [
                        {"id": g[0], "name": g[1], "ownerId": g[2], "memberCount": int(g[3])}
                        for g in groups
                    ],
                    "circleTrending": [
                        {"title": t[0], "count": int(t[1])}
                        for t in circle_trending
                    ],
                    "requests": {
                        "incoming": [{"id": r[0], "userId": r[1], "username": r[2], "createdAt": r[3]} for r in incoming],
                        "outgoing": [{"id": r[0], "userId": r[1], "username": r[2], "createdAt": r[3]} for r in outgoing],
                    },
                    "suggestions": [
                        {"id": s[0], "fromUsername": s[1], "title": s[2], "message": s[3], "seen": s[4], "createdAt": s[5], "reaction": s[6], "saved": s[7]}
                        for s in suggestions
                    ],
                    "invites": [
                        {"id": i[0], "code": i[1], "title": i[2], "fromUsername": i[3], "createdAt": i[4]}
                        for i in invites
                    ],
                    "notifications": [
                        {"id": n[0], "kind": n[1], "payload": n[2], "seen": n[3], "createdAt": n[4]}
                        for n in notifications
                    ],
                    "parties": [
                        {"code": p[0], "state": p[1], "title": p[2], "hostUsername": p[3], "createdAt": p[4]}
                        for p in parties
                    ],
                })
        except RuntimeError:
            _send(self, 503, {"error": "Account service is not configured."})
        except psycopg.Error as error:
            _log_storage_error(error)
            _send(self, 503, {"error": "Account storage is unavailable."})

    # ------------------------------------------------------------ POST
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
        try:
            with _connect() as conn:
                user = _authenticated_user(conn, self)
                if not user:
                    _send(self, 401, {"error": "Sign in to use your account."})
                    return
                handler_fn = {
                    "set_username": self._set_username,
                    "profile_update": self._profile_update,
                    "send_request": self._send_request,
                    "respond_request": self._respond_request,
                    "remove_friend": self._remove_friend,
                    "suggest_title": self._suggest_title,
                    "suggest_react": self._suggest_react,
                    "suggest_save": self._suggest_save,
                    "dm_send": self._dm_send,
                    "group_create": self._group_create,
                    "group_add": self._group_add,
                    "group_leave": self._group_leave,
                    "group_message": self._group_message,
                    "mark_suggestions_seen": self._mark_suggestions_seen,
                    "notifications_seen": self._notifications_seen,
                    "party_create": self._party_create,
                    "party_join": self._party_join,
                    "party_update": self._party_update,
                    "party_invite": self._party_invite,
                    "party_respond": self._party_respond,
                    "party_chat": self._party_chat,
                    "party_leave": self._party_leave,
                }.get(action)
                if handler_fn is None:
                    _send(self, 400, {"error": "Unknown social action."})
                    return
                handler_fn(conn, user, body)
        except ValueError as error:
            _send(self, 400, {"error": str(error)})
        except RuntimeError:
            _send(self, 503, {"error": "Account service is not configured."})
        except psycopg.Error as error:
            _log_storage_error(error)
            _send(self, 503, {"error": "Account storage is unavailable."})

    # --------------------------------------------------------- actions
    def _set_username(self, conn, user, body):
        username = body.get("username")
        if not isinstance(username, str):
            raise ValueError("Enter a username.")
        username = username.strip()
        if not _USERNAME_RE.fullmatch(username):
            raise ValueError("Use 3-24 letters, numbers or underscores.")
        taken = conn.execute(
            "SELECT 1 FROM nightowl_account_users WHERE lower(username) = lower(%s) AND id::text <> %s",
            (username, user["id"]),
        ).fetchone()
        if taken:
            _send(self, 409, {"error": "That username is already taken."})
            return
        conn.execute("UPDATE nightowl_account_users SET username = %s WHERE id = %s", (username, user["id"]))
        _send(self, 200, {"ok": True, "username": username})

    def _send_request(self, conn, user, body):
        target = body.get("username")
        if not isinstance(target, str) or not target.strip():
            raise ValueError("Enter a username.")
        row = conn.execute(
            "SELECT id::text FROM nightowl_account_users WHERE lower(username) = lower(%s)",
            (target.strip(),),
        ).fetchone()
        if not row:
            _send(self, 404, {"error": "No account with that username."})
            return
        target_id = row[0]
        if target_id == user["id"]:
            raise ValueError("You cannot add yourself.")
        low, high = sorted([user["id"], target_id])
        if conn.execute("SELECT 1 FROM nightowl_friendships WHERE user_low::text = %s AND user_high::text = %s", (low, high)).fetchone():
            _send(self, 409, {"error": "You are already friends."})
            return
        reverse = conn.execute(
            "SELECT id::text FROM nightowl_friend_requests WHERE from_user::text = %s AND to_user::text = %s AND status = 'pending'",
            (target_id, user["id"]),
        ).fetchone()
        if reverse:
            conn.execute("UPDATE nightowl_friend_requests SET status = 'accepted', decided_at = now() WHERE id = %s", (reverse[0],))
            conn.execute("INSERT INTO nightowl_friendships (user_low, user_high) VALUES (%s, %s) ON CONFLICT DO NOTHING", (low, high))
            _notify(conn, target_id, "friend_accept", {"username": user["username"]})
            _send(self, 200, {"ok": True, "friends": True})
            return
        conn.execute(
            """
            INSERT INTO nightowl_friend_requests (from_user, to_user)
            VALUES (%s, %s)
            ON CONFLICT DO NOTHING
            """,
            (user["id"], target_id),
        )
        _notify(conn, target_id, "friend_request", {"username": user["username"]})
        _send(self, 200, {"ok": True})

    def _respond_request(self, conn, user, body):
        request_id = str(body.get("requestId") or "")
        accept = bool(body.get("accept"))
        row = conn.execute(
            "SELECT from_user::text FROM nightowl_friend_requests WHERE id::text = %s AND to_user::text = %s AND status = 'pending'",
            (request_id, user["id"]),
        ).fetchone()
        if not row:
            _send(self, 404, {"error": "Request not found."})
            return
        from_id = row[0]
        conn.execute(
            "UPDATE nightowl_friend_requests SET status = %s, decided_at = now() WHERE id::text = %s",
            ("accepted" if accept else "declined", request_id),
        )
        if accept:
            low, high = sorted([user["id"], from_id])
            conn.execute("INSERT INTO nightowl_friendships (user_low, user_high) VALUES (%s, %s) ON CONFLICT DO NOTHING", (low, high))
            _notify(conn, from_id, "friend_accept", {"username": user["username"]})
        _send(self, 200, {"ok": True})

    def _remove_friend(self, conn, user, body):
        friend_id = str(body.get("friendId") or "")
        if not friend_id or friend_id == user["id"]:
            _send(self, 400, {"error": "Invalid friend."})
            return
        low, high = sorted([user["id"], friend_id])
        if not conn.execute(
            "SELECT 1 FROM nightowl_friendships WHERE user_low::text = %s AND user_high::text = %s",
            (low, high),
        ).fetchone():
            _send(self, 404, {"error": "Friendship not found."})
            return
        conn.execute("DELETE FROM nightowl_friendships WHERE user_low::text = %s AND user_high::text = %s", (low, high))
        _send(self, 200, {"ok": True})

    def _suggest_title(self, conn, user, body):
        friend_id = str(body.get("friendId") or "")
        title = _clean_title(body.get("title"))
        message = str(body.get("message") or "")[:280]
        low, high = sorted([user["id"], friend_id])
        if not conn.execute("SELECT 1 FROM nightowl_friendships WHERE user_low::text = %s AND user_high::text = %s", (low, high)).fetchone():
            _send(self, 403, {"error": "You can only suggest titles to friends."})
            return
        conn.execute(
            "INSERT INTO nightowl_title_suggestions (from_user, to_user, title, message) VALUES (%s, %s, %s, %s)",
            (user["id"], friend_id, Jsonb(title), message),
        )
        _notify(conn, friend_id, "suggestion", {"title": title["title"], "fromUsername": user["username"]})
        _send(self, 200, {"ok": True})

    def _mark_suggestions_seen(self, conn, user, body):
        conn.execute("UPDATE nightowl_title_suggestions SET seen = true, seen_at = now() WHERE to_user::text = %s AND seen = false", (user["id"],))
        _send(self, 200, {"ok": True})

    def _suggest_react(self, conn, user, body):
        suggestion_id = str(body.get("suggestionId") or "")
        reaction = body.get("reaction")
        if reaction not in ("love", "like", "meh", None):
            raise ValueError("Invalid reaction.")
        row = conn.execute(
            "UPDATE nightowl_title_suggestions SET reaction = %s WHERE id::text = %s AND to_user::text = %s RETURNING id::text",
            (reaction, suggestion_id, user["id"]),
        ).fetchone()
        if not row:
            _send(self, 404, {"error": "Suggestion not found."})
            return
        _send(self, 200, {"ok": True})

    def _suggest_save(self, conn, user, body):
        suggestion_id = str(body.get("suggestionId") or "")
        saved = bool(body.get("saved", True))
        row = conn.execute(
            "UPDATE nightowl_title_suggestions SET saved = %s WHERE id::text = %s AND to_user::text = %s RETURNING id::text",
            (saved, suggestion_id, user["id"]),
        ).fetchone()
        if not row:
            _send(self, 404, {"error": "Suggestion not found."})
            return
        _send(self, 200, {"ok": True})

    def _chat_thread(self, conn, user, friend_id):
        if not friend_id or friend_id == user["id"]:
            _send(self, 400, {"error": "Invalid conversation."})
            return
        low, high = sorted([user["id"], friend_id])
        if not conn.execute("SELECT 1 FROM nightowl_friendships WHERE user_low::text = %s AND user_high::text = %s", (low, high)).fetchone():
            _send(self, 403, {"error": "You can only message friends."})
            return
        rows = conn.execute(
            """
            SELECT m.id::text, fu.username, m.from_user::text, m.body, m.created_at::text, m.read_at IS NOT NULL
            FROM nightowl_direct_messages m
            JOIN nightowl_account_users fu ON fu.id = m.from_user
            WHERE (m.from_user::text = %s AND m.to_user::text = %s)
               OR (m.from_user::text = %s AND m.to_user::text = %s)
            ORDER BY m.created_at DESC LIMIT 60
            """,
            (user["id"], friend_id, friend_id, user["id"]),
        ).fetchall()
        conn.execute(
            "UPDATE nightowl_direct_messages SET read_at = now() WHERE to_user::text = %s AND from_user::text = %s AND read_at IS NULL",
            (user["id"], friend_id),
        )
        friend = conn.execute("SELECT username FROM nightowl_account_users WHERE id::text = %s", (friend_id,)).fetchone()
        _send(self, 200, {
            "friend": {"id": friend_id, "username": friend[0] if friend else ""},
            "messages": [
                {"id": r[0], "fromUsername": r[1], "mine": r[2] == user["id"], "body": r[3], "createdAt": r[4], "status": "seen" if r[5] else "sent"}
                for r in reversed(rows)
            ],
        })

    def _dm_send(self, conn, user, body):
        friend_id = str(body.get("friendId") or "")
        if not friend_id or friend_id == user["id"]:
            _send(self, 400, {"error": "Invalid conversation."})
            return
        text = body.get("body")
        if not isinstance(text, str):
            raise ValueError("Write a message.")
        text = text.strip()[:500]
        if not text:
            raise ValueError("Write a message.")
        low, high = sorted([user["id"], friend_id])
        if not conn.execute("SELECT 1 FROM nightowl_friendships WHERE user_low::text = %s AND user_high::text = %s", (low, high)).fetchone():
            _send(self, 403, {"error": "You can only message friends."})
            return
        row = conn.execute(
            "INSERT INTO nightowl_direct_messages (from_user, to_user, body) VALUES (%s, %s, %s) RETURNING id::text, created_at::text",
            (user["id"], friend_id, text),
        ).fetchone()
        _send(self, 200, {"ok": True, "message": {"id": row[0], "createdAt": row[1], "status": "sent"}})

    def _group_thread(self, conn, user, group_id):
        if not conn.execute("SELECT 1 FROM nightowl_group_members WHERE group_id::text = %s AND user_id::text = %s", (group_id, user["id"])).fetchone():
            _send(self, 403, {"error": "You are not in this group."})
            return
        group = conn.execute("SELECT id::text, name, owner_user::text FROM nightowl_groups WHERE id::text = %s", (group_id,)).fetchone()
        if not group:
            _send(self, 404, {"error": "Group not found."})
            return
        members = conn.execute(
            """
            SELECT u.id::text, u.username FROM nightowl_group_members m
            JOIN nightowl_account_users u ON u.id = m.user_id
            WHERE m.group_id::text = %s ORDER BY m.joined_at
            """,
            (group_id,),
        ).fetchall()
        rows = conn.execute(
            """
            SELECT m.id::text, u.username, m.user_id::text, m.body, m.created_at::text
            FROM nightowl_group_messages m
            JOIN nightowl_account_users u ON u.id = m.user_id
            WHERE m.group_id::text = %s
            ORDER BY m.created_at DESC LIMIT 60
            """,
            (group_id,),
        ).fetchall()
        _send(self, 200, {
            "group": {"id": group[0], "name": group[1], "ownerId": group[2], "members": [_user_public(m) for m in members]},
            "messages": [
                {"id": r[0], "fromUsername": r[1], "mine": r[2] == user["id"], "body": r[3], "createdAt": r[4]}
                for r in reversed(rows)
            ],
        })

    def _group_create(self, conn, user, body):
        name = body.get("name")
        if not isinstance(name, str) or not name.strip():
            raise ValueError("Name your group.")
        member_ids = body.get("memberIds") or []
        if not isinstance(member_ids, list) or len(member_ids) > 30:
            raise ValueError("Invalid members.")
        row = conn.execute(
            "INSERT INTO nightowl_groups (name, owner_user) VALUES (%s, %s) RETURNING id::text",
            (name.strip()[:60], user["id"]),
        ).fetchone()
        conn.execute("INSERT INTO nightowl_group_members (group_id, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING", (row[0], user["id"]))
        for member_id in member_ids:
            member_id = str(member_id)
            low, high = sorted([user["id"], member_id])
            if not conn.execute("SELECT 1 FROM nightowl_friendships WHERE user_low::text = %s AND user_high::text = %s", (low, high)).fetchone():
                continue
            conn.execute("INSERT INTO nightowl_group_members (group_id, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING", (row[0], member_id))
        _send(self, 200, {"ok": True, "groupId": row[0]})

    def _group_add(self, conn, user, body):
        group_id = str(body.get("groupId") or "")
        friend_id = str(body.get("friendId") or "")
        if not conn.execute("SELECT 1 FROM nightowl_group_members WHERE group_id::text = %s AND user_id::text = %s", (group_id, user["id"])).fetchone():
            _send(self, 403, {"error": "You are not in this group."})
            return
        low, high = sorted([user["id"], friend_id])
        if not conn.execute("SELECT 1 FROM nightowl_friendships WHERE user_low::text = %s AND user_high::text = %s", (low, high)).fetchone():
            _send(self, 403, {"error": "You can only add friends."})
            return
        conn.execute("INSERT INTO nightowl_group_members (group_id, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING", (group_id, friend_id))
        _send(self, 200, {"ok": True})

    def _group_leave(self, conn, user, body):
        group_id = str(body.get("groupId") or "")
        conn.execute("DELETE FROM nightowl_group_members WHERE group_id::text = %s AND user_id::text = %s", (group_id, user["id"]))
        _send(self, 200, {"ok": True})

    def _group_message(self, conn, user, body):
        group_id = str(body.get("groupId") or "")
        text = body.get("body")
        if not isinstance(text, str):
            raise ValueError("Write a message.")
        text = text.strip()[:500]
        if not text:
            raise ValueError("Write a message.")
        if not conn.execute("SELECT 1 FROM nightowl_group_members WHERE group_id::text = %s AND user_id::text = %s", (group_id, user["id"])).fetchone():
            _send(self, 403, {"error": "You are not in this group."})
            return
        conn.execute("INSERT INTO nightowl_group_messages (group_id, user_id, body) VALUES (%s, %s, %s)", (group_id, user["id"], text))
        _send(self, 200, {"ok": True})

    def _notifications_seen(self, conn, user, body):
        conn.execute("UPDATE nightowl_notifications SET seen = true WHERE user_id::text = %s AND seen = false", (user["id"],))
        _send(self, 200, {"ok": True})

    def _profile_update(self, conn, user, body):
        color = body.get("avatarColor")
        bio = body.get("bio")
        if color is not None:
            if not isinstance(color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
                raise ValueError("Invalid avatar color.")
            conn.execute("UPDATE nightowl_account_users SET avatar_color = %s WHERE id = %s", (color, user["id"]))
        if bio is not None:
            if not isinstance(bio, str):
                raise ValueError("Invalid bio.")
            conn.execute("UPDATE nightowl_account_users SET bio = %s WHERE id = %s", (bio[:200], user["id"]))
        _send(self, 200, {"ok": True})

    # ------------------------------------------------------ watch party
    def _party_state(self, conn, user, code):
        row = conn.execute(
            """
            SELECT p.id::text, p.host_user::text, p.title, p.episode, p.state, p.position_seconds,
                   EXTRACT(EPOCH FROM (now() - p.state_changed_at))::float8,
                   EXTRACT(EPOCH FROM now())::float8
            FROM nightowl_watch_parties p
            JOIN nightowl_watch_party_members m ON m.party_id = p.id
            WHERE p.code = %s AND m.user_id::text = %s AND p.ended_at IS NULL
            """,
            (code, user["id"]),
        ).fetchone()
        if not row:
            _send(self, 404, {"error": "Party not found."})
            return
        conn.execute("UPDATE nightowl_watch_party_members SET last_seen_at = now() WHERE party_id = %s AND user_id::text = %s", (row[0], user["id"]))
        elapsed = row[6] if row[4] == "playing" else 0
        members = conn.execute(
            """
            SELECT u.id::text, u.username
            FROM nightowl_watch_party_members m
            JOIN nightowl_account_users u ON u.id = m.user_id
            WHERE m.party_id = %s
            ORDER BY m.joined_at
            """,
            (row[0],),
        ).fetchall()
        messages = conn.execute(
            """
            SELECT m.id::text, u.username, m.body, m.created_at::text
            FROM nightowl_party_messages m
            JOIN nightowl_account_users u ON u.id = m.user_id
            WHERE m.party_id = %s
            ORDER BY m.created_at DESC LIMIT 40
            """,
            (row[0],),
        ).fetchall()
        _send(self, 200, {
            "party": {
                "code": code,
                "isHost": row[1] == user["id"],
                "hostId": row[1],
                "title": row[2],
                "episode": row[3],
                "state": row[4],
                "positionSeconds": round(float(row[5]) + float(elapsed), 2),
                "serverNow": row[7],
                "members": [_user_public(m) for m in members],
                "messages": [
                    {"id": m[0], "username": m[1], "body": m[2], "createdAt": m[3]}
                    for m in reversed(messages)
                ],
            },
        })

    def _party_create(self, conn, user, body):
        title = _clean_title(body.get("title"))
        episode = _clean_episode(body.get("episode"))
        code = _new_party_code(conn)
        row = conn.execute(
            "INSERT INTO nightowl_watch_parties (code, host_user, title, episode) VALUES (%s, %s, %s, %s) RETURNING id::text",
            (code, user["id"], Jsonb(title), Jsonb(episode) if episode else None),
        ).fetchone()
        conn.execute("INSERT INTO nightowl_watch_party_members (party_id, user_id) VALUES (%s, %s)", (row[0], user["id"]))
        _send(self, 200, {"ok": True, "code": code})

    def _party_join(self, conn, user, body):
        code = str(body.get("code") or "").strip().upper()
        row = conn.execute("SELECT id::text FROM nightowl_watch_parties WHERE code = %s AND ended_at IS NULL", (code,)).fetchone()
        if not row:
            _send(self, 404, {"error": "Party not found."})
            return
        conn.execute("INSERT INTO nightowl_watch_party_members (party_id, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING", (row[0], user["id"]))
        _send(self, 200, {"ok": True, "code": code})

    def _party_update(self, conn, user, body):
        code = str(body.get("code") or "").strip().upper()
        state = body.get("state")
        if state not in ("playing", "paused"):
            raise ValueError("Invalid party state.")
        try:
            position = max(0.0, float(body.get("positionSeconds") or 0))
        except (TypeError, ValueError):
            raise ValueError("Invalid position.")
        row = conn.execute(
            "SELECT id::text, host_user::text FROM nightowl_watch_parties WHERE code = %s AND ended_at IS NULL",
            (code,),
        ).fetchone()
        if not row:
            _send(self, 404, {"error": "Party not found."})
            return
        if row[1] != user["id"]:
            _send(self, 403, {"error": "Only the host controls playback."})
            return
        conn.execute(
            "UPDATE nightowl_watch_parties SET state = %s, position_seconds = %s, state_changed_at = now() WHERE id = %s",
            (state, position, row[0]),
        )
        _send(self, 200, {"ok": True})

    def _party_leave(self, conn, user, body):
        code = str(body.get("code") or "").strip().upper()
        row = conn.execute(
            "SELECT p.id::text, p.host_user::text FROM nightowl_watch_parties p WHERE p.code = %s AND p.ended_at IS NULL",
            (code,),
        ).fetchone()
        if row:
            if row[1] == user["id"]:
                conn.execute("UPDATE nightowl_watch_parties SET ended_at = now() WHERE id = %s", (row[0],))
            else:
                conn.execute("DELETE FROM nightowl_watch_party_members WHERE party_id = %s AND user_id::text = %s", (row[0], user["id"]))
        _send(self, 200, {"ok": True})

    def _party_invite(self, conn, user, body):
        code = str(body.get("code") or "").strip().upper()
        friend_ids = body.get("friendIds") or []
        if not isinstance(friend_ids, list) or len(friend_ids) > 30:
            raise ValueError("Invalid friends list.")
        party = conn.execute(
            "SELECT id::text, host_user::text, title FROM nightowl_watch_parties WHERE code = %s AND ended_at IS NULL",
            (code,),
        ).fetchone()
        if not party:
            _send(self, 404, {"error": "Party not found."})
            return
        if party[1] != user["id"]:
            _send(self, 403, {"error": "Only the host can invite friends."})
            return
        invited = 0
        for friend_id in friend_ids:
            friend_id = str(friend_id)
            low, high = sorted([user["id"], friend_id])
            if not conn.execute("SELECT 1 FROM nightowl_friendships WHERE user_low::text = %s AND user_high::text = %s", (low, high)).fetchone():
                continue
            conn.execute(
                "INSERT INTO nightowl_party_invites (party_id, invited_user, invited_by) VALUES (%s, %s, %s) ON CONFLICT DO NOTHING",
                (party[0], friend_id, user["id"]),
            )
            _notify(conn, friend_id, "party_invite", {"code": code, "title": party[2]})
            invited += 1
        _send(self, 200, {"ok": True, "invited": invited})

    def _party_respond(self, conn, user, body):
        invite_id = str(body.get("inviteId") or "")
        accept = bool(body.get("accept"))
        invite = conn.execute(
            "SELECT party_id::text FROM nightowl_party_invites WHERE id::text = %s AND invited_user::text = %s AND status = 'pending'",
            (invite_id, user["id"]),
        ).fetchone()
        if not invite:
            _send(self, 404, {"error": "Invite not found."})
            return
        conn.execute(
            "UPDATE nightowl_party_invites SET status = %s WHERE id::text = %s",
            ("accepted" if accept else "declined", invite_id),
        )
        if accept:
            conn.execute("INSERT INTO nightowl_watch_party_members (party_id, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING", (invite[0], user["id"]))
        _send(self, 200, {"ok": True})

    def _party_chat(self, conn, user, body):
        code = str(body.get("code") or "").strip().upper()
        text = body.get("body")
        if not isinstance(text, str):
            raise ValueError("Write a message.")
        text = text.strip()[:280]
        if not text:
            raise ValueError("Write a message.")
        row = conn.execute(
            """
            SELECT p.id::text FROM nightowl_watch_parties p
            JOIN nightowl_watch_party_members m ON m.party_id = p.id
            WHERE p.code = %s AND m.user_id::text = %s AND p.ended_at IS NULL
            """,
            (code, user["id"]),
        ).fetchone()
        if not row:
            _send(self, 404, {"error": "Party not found."})
            return
        conn.execute("INSERT INTO nightowl_party_messages (party_id, user_id, body) VALUES (%s, %s, %s)", (row[0], user["id"], text))
        _send(self, 200, {"ok": True})
