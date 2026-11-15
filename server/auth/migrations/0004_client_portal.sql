-- Client grants are separate from ledger backups. No grants exist until the owner creates them.
CREATE TABLE portal_clients (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  google_enabled INTEGER NOT NULL DEFAULT 1 CHECK (google_enabled IN (0,1)),
  password_enabled INTEGER NOT NULL DEFAULT 1 CHECK (password_enabled IN (0,1)),
  invite_hash TEXT UNIQUE,
  invite_expires_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE portal_grants (
  client_id TEXT NOT NULL REFERENCES portal_clients(id) ON DELETE CASCADE,
  ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  PRIMARY KEY (client_id, ledger_id)
);
CREATE TABLE portal_redemptions (
  id TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL REFERENCES portal_clients(id) ON DELETE CASCADE,
  redeemed_at TEXT NOT NULL
);
