-- Social layer: unique usernames, friendships, title suggestions, watch parties.
-- Apply once to the Neon database (after account_schema.sql).

-- ---------- usernames ----------
ALTER TABLE nightowl_account_users
  ADD COLUMN IF NOT EXISTS username text;

-- usernames are unique regardless of case, 3-24 chars, letters/digits/underscore
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'nightowl_account_users_username_format'
  ) THEN
    ALTER TABLE nightowl_account_users
      ADD CONSTRAINT nightowl_account_users_username_format
      CHECK (username IS NULL OR username ~ '^[A-Za-z0-9_]{3,24}$');
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS nightowl_account_users_username_lower_idx
  ON nightowl_account_users (lower(username))
  WHERE username IS NOT NULL;

-- ---------- friend requests ----------
CREATE TABLE IF NOT EXISTS nightowl_friend_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  to_user uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (from_user <> to_user)
);

-- only one pending request per direction
CREATE UNIQUE INDEX IF NOT EXISTS nightowl_friend_requests_pending_idx
  ON nightowl_friend_requests (from_user, to_user)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS nightowl_friend_requests_to_idx
  ON nightowl_friend_requests (to_user, status, created_at DESC);

-- ---------- friendships (one row per pair, stored ordered) ----------
CREATE TABLE IF NOT EXISTS nightowl_friendships (
  user_low uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  user_high uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_low, user_high),
  CHECK (user_low < user_high)
);

CREATE INDEX IF NOT EXISTS nightowl_friendships_high_idx
  ON nightowl_friendships (user_high);

-- ---------- title suggestions between friends ----------
CREATE TABLE IF NOT EXISTS nightowl_title_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  to_user uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  title jsonb NOT NULL,
  message text,
  seen boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nightowl_title_suggestions_to_idx
  ON nightowl_title_suggestions (to_user, seen, created_at DESC);

-- ---------- watch parties ----------
CREATE TABLE IF NOT EXISTS nightowl_watch_parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  host_user uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  title jsonb NOT NULL,
  episode jsonb,
  state text NOT NULL DEFAULT 'paused' CHECK (state IN ('playing', 'paused')),
  position_seconds double precision NOT NULL DEFAULT 0,
  state_changed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);

CREATE TABLE IF NOT EXISTS nightowl_watch_party_members (
  party_id uuid NOT NULL REFERENCES nightowl_watch_parties(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (party_id, user_id)
);
