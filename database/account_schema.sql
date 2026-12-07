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

-- Owner approval workflow for new sign-ups.
ALTER TABLE nightowl_account_users
  ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS nightowl_account_signup_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text,
  approved boolean NOT NULL DEFAULT false,
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS nightowl_account_signup_requests_email_lower_idx
  ON nightowl_account_signup_requests (lower(email));

CREATE INDEX IF NOT EXISTS nightowl_account_signup_requests_created_idx
  ON nightowl_account_signup_requests (requested_at DESC);

-- After the owner account exists, grant owner access to that known account
-- in Neon. Do not automatically grant admin to an arbitrary public sign-up.


-- Neon Table Editor approval: set approved = true on a pending row.
-- The trigger creates the login account and library, then clears the request's
-- password hash so credentials are not duplicated in the request queue.
ALTER TABLE nightowl_account_signup_requests
  ADD COLUMN IF NOT EXISTS approved boolean NOT NULL DEFAULT false;
ALTER TABLE nightowl_account_signup_requests
  ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE nightowl_account_signup_requests
  ADD COLUMN IF NOT EXISTS decided_at timestamptz;

CREATE OR REPLACE FUNCTION nightowl_apply_signup_approval()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  approved_user_id uuid;
BEGIN
  IF OLD.approved AND NOT NEW.approved THEN
    RAISE EXCEPTION 'Signup approval is final';
  END IF;

  IF NEW.approved AND NOT OLD.approved THEN
    IF NEW.password_hash IS NULL THEN
      RAISE EXCEPTION 'Signup request has no password hash';
    END IF;

    INSERT INTO nightowl_account_users (email, password_hash)
    VALUES (NEW.email, NEW.password_hash)
    ON CONFLICT DO NOTHING
    RETURNING id INTO approved_user_id;

    IF approved_user_id IS NULL THEN
      RAISE EXCEPTION 'An account already exists for this email';
    END IF;

    INSERT INTO nightowl_account_library (user_id, library)
    VALUES (approved_user_id, '{"continueWatching":[],"wishlist":[],"settings":{}}'::jsonb);

    NEW.password_hash := NULL;
    NEW.decided_at := now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS nightowl_signup_approval_trigger
  ON nightowl_account_signup_requests;
CREATE TRIGGER nightowl_signup_approval_trigger
  BEFORE UPDATE OF approved ON nightowl_account_signup_requests
  FOR EACH ROW
  EXECUTE FUNCTION nightowl_apply_signup_approval();
