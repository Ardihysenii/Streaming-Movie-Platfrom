-- Apply once to the Neon database before enabling account sign-in.
-- Keep DATABASE_URL server-only; use a dedicated runtime role with access only
-- to these tables instead of the project owner role.
CREATE TABLE IF NOT EXISTS nightowl_account_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS nightowl_account_users_email_lower_idx
  ON nightowl_account_users (lower(email));

CREATE TABLE IF NOT EXISTS nightowl_account_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nightowl_account_sessions_user_idx
  ON nightowl_account_sessions (user_id);

CREATE INDEX IF NOT EXISTS nightowl_account_sessions_expiry_idx
  ON nightowl_account_sessions (expires_at);

CREATE TABLE IF NOT EXISTS nightowl_account_library (
  user_id uuid PRIMARY KEY REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  library jsonb NOT NULL DEFAULT '{"continueWatching":[],"wishlist":[],"settings":{}}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS nightowl_account_auth_limits (
  bucket_hash text PRIMARY KEY,
  attempts integer NOT NULL DEFAULT 0,
  reset_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS nightowl_account_auth_limits_reset_idx
  ON nightowl_account_auth_limits (reset_at);
