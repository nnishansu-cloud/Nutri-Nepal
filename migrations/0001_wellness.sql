CREATE TABLE wellness_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','professional','admin')),
  professional_requested INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE wellness_sessions (
  hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES wellness_users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX wellness_sessions_user ON wellness_sessions(user_id);

CREATE TABLE wellness_rate (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX wellness_rate_expiry ON wellness_rate(expires);
CREATE TABLE wellness_records (
  user_id TEXT NOT NULL REFERENCES wellness_users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT,
  revision INTEGER NOT NULL,
  sequence INTEGER NOT NULL,
  mutation TEXT NOT NULL,
  PRIMARY KEY(user_id,id)
);
CREATE INDEX wellness_changes ON wellness_records(user_id,sequence);
CREATE TABLE wellness_consent (
  client_id TEXT NOT NULL REFERENCES wellness_users(id) ON DELETE CASCADE,
  professional_id TEXT NOT NULL REFERENCES wellness_users(id) ON DELETE CASCADE,
  since INTEGER NOT NULL,
  PRIMARY KEY(client_id,professional_id)
);
CREATE INDEX wellness_consent_professional ON wellness_consent(professional_id);
CREATE TABLE wellness_care (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES wellness_users(id) ON DELETE CASCADE,
  professional_id TEXT NOT NULL REFERENCES wellness_users(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES wellness_users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX wellness_care_pair ON wellness_care(client_id,professional_id,created);
CREATE TABLE wellness_catalog (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  body TEXT NOT NULL
);
