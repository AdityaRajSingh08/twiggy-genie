-- One Genie conversation per user. Kept on the server, so the ordering gate never trusts the browser.
CREATE TABLE chats (
  user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  messages   jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
