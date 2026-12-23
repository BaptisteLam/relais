ALTER TABLE usage ADD COLUMN diagnoses INTEGER NOT NULL DEFAULT 0;
-- Lets an AI agent read a person's projects and suggest changes. It can't apply any.
CREATE TABLE agent_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  hint TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX agent_tokens_user ON agent_tokens (user_id);
