-- Social layer v3: direct messages + saved suggestions.
-- Apply once to the Neon database (after social_schema_v2.sql).

CREATE TABLE IF NOT EXISTS nightowl_direct_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  to_user uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  body text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_user <> to_user)
);

CREATE INDEX IF NOT EXISTS nightowl_direct_messages_thread_idx
  ON nightowl_direct_messages (from_user, to_user, created_at DESC);

CREATE INDEX IF NOT EXISTS nightowl_direct_messages_unread_idx
  ON nightowl_direct_messages (to_user, read_at)
  WHERE read_at IS NULL;

ALTER TABLE nightowl_title_suggestions
  ADD COLUMN IF NOT EXISTS saved boolean NOT NULL DEFAULT false;
