ALTER TABLE users ADD COLUMN stripe_customer_id TEXT;
ALTER TABLE users ADD COLUMN plan_status TEXT;
ALTER TABLE users ADD COLUMN plan_ends_at INTEGER;
-- When the subscription was last read from Stripe. An older read never overwrites a newer one.
ALTER TABLE users ADD COLUMN plan_synced_at INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX users_customer ON users (stripe_customer_id);
CREATE TABLE members (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, user_id)
);
CREATE INDEX members_user ON members (user_id);
CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX invites_owner ON invites (owner_id);
