CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULL for automated-test users, who sign in only with a token.
  email         text UNIQUE CHECK (email = lower(email)),
  password_hash text,
  is_eval       boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (is_eval OR (email IS NOT NULL AND password_hash IS NOT NULL))
);

-- Exactly one profile per user: user_id is both the key and the owner.
CREATE TABLE profiles (
  user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name           text,
  address        text,
  city           text,
  diet           text NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens      text[] NOT NULL DEFAULT '{}',
  default_budget integer CHECK (default_budget > 0),  -- whole rupees; NULL = no limit
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Only a hash of each token is stored, so a database leak does not leak logins.
CREATE TABLE api_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  kind         text NOT NULL CHECK (kind IN ('session', 'mcp', 'eval')),
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX api_tokens_user_idx ON api_tokens (user_id);
