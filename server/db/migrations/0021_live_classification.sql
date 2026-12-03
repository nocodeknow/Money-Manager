CREATE TABLE live_classification_settings (
  id INTEGER PRIMARY KEY CONSTRAINT live_classification_singleton CHECK(id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CONSTRAINT live_classification_enabled CHECK(enabled IN (0, 1)),
  base_url TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  encrypted_key TEXT,
  key_suffix TEXT,
  version INTEGER NOT NULL DEFAULT 0,
  last_status TEXT CONSTRAINT live_classification_status CHECK(last_status IN ('processed', 'ignored', 'pending', 'error')),
  last_error TEXT,
  last_finished_at TEXT
);
--> statement-breakpoint
INSERT INTO live_classification_settings (id) VALUES (1);
--> statement-breakpoint
ALTER TABLE raw_ingest_events ADD COLUMN classifier_attempted_at TEXT;
--> statement-breakpoint
ALTER TABLE raw_ingest_events ADD COLUMN classifier_lease TEXT;
