-- Social layer v4: groups and group chat.
-- Apply once to the Neon database (after social_schema_v3.sql).

CREATE TABLE IF NOT EXISTS nightowl_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  owner_user uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS nightowl_group_members (
  group_id uuid NOT NULL REFERENCES nightowl_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS nightowl_group_members_user_idx
  ON nightowl_group_members (user_id);

CREATE TABLE IF NOT EXISTS nightowl_group_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES nightowl_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES nightowl_account_users(id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nightowl_group_messages_group_idx
  ON nightowl_group_messages (group_id, created_at DESC);
