-- Social layer v2: profiles, presence, party invites, party chat, notifications.
-- Apply once to the Neon database (after social_schema.sql).

-- ---------- profiles & presence ----------
ALTER TABLE nightowl_account_users
  ADD COLUMN IF NOT EXISTS avatar_color text,
  ADD COLUMN IF NOT EXISTS bio text,
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

-- ---------- party invites ----------
CREATE TABLE IF NOT EXISTS nightowl_party_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id uuid NOT NULL REFERENCES nightowl_watch_parties(id) ON DELETE CASCADE,
  invited_user uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (party_id, invited_user)
);

CREATE INDEX IF NOT EXISTS nightowl_party_invites_user_idx
  ON nightowl_party_invites (invited_user, status, created_at DESC);

-- ---------- party chat ----------
CREATE TABLE IF NOT EXISTS nightowl_party_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id uuid NOT NULL REFERENCES nightowl_watch_parties(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nightowl_party_messages_party_idx
  ON nightowl_party_messages (party_id, created_at DESC);

-- ---------- notifications ----------
CREATE TABLE IF NOT EXISTS nightowl_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('friend_request', 'friend_accept', 'suggestion', 'party_invite', 'party_started')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  seen boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nightowl_notifications_user_idx
  ON nightowl_notifications (user_id, seen, created_at DESC);

-- ---------- suggestion extras ----------
ALTER TABLE nightowl_title_suggestions
  ADD COLUMN IF NOT EXISTS reaction text,
  ADD COLUMN IF NOT EXISTS seen_at timestamptz;
