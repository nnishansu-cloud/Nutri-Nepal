CREATE TABLE wellness_passkeys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES wellness_users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  transports TEXT NOT NULL
);
CREATE INDEX wellness_passkey_user ON wellness_passkeys(user_id);
CREATE TABLE wellness_challenges (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,
  user_id TEXT,
  email TEXT,
  challenge TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX wellness_challenge_expiry ON wellness_challenges(expires);
