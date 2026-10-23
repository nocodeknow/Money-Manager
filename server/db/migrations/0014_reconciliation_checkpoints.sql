CREATE TABLE reconciliation_checkpoints (
  id TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL CHECK(date >= '0001-01-01' AND date(date, '+0 days') IS date),
  created_at TEXT NOT NULL,
  invalidated_at TEXT,
  invalidated_from TEXT,
  CHECK((invalidated_at IS NULL) = (invalidated_from IS NULL))
);
CREATE UNIQUE INDEX checkpoints_valid_date ON reconciliation_checkpoints(date) WHERE invalidated_at IS NULL;
CREATE TRIGGER checkpoints_revision_insert AFTER INSERT ON reconciliation_checkpoints
BEGIN UPDATE ledger_state SET revision = revision + 1 WHERE id=1; END;
CREATE TRIGGER checkpoints_revision_update AFTER UPDATE ON reconciliation_checkpoints
BEGIN UPDATE ledger_state SET revision = revision + 1 WHERE id=1; END;
