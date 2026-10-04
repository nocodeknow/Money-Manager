INSERT INTO ledger_state (id, revision) VALUES (1, 0);
--> statement-breakpoint
CREATE TRIGGER ledgers_revision_insert
AFTER INSERT ON ledgers
BEGIN
  UPDATE ledger_state SET revision = revision + 1 WHERE id = 1;
END;
--> statement-breakpoint
CREATE TRIGGER ledgers_revision_update
AFTER UPDATE ON ledgers
BEGIN
  UPDATE ledger_state SET revision = revision + 1 WHERE id = 1;
END;
--> statement-breakpoint
CREATE TRIGGER ledgers_revision_delete
AFTER DELETE ON ledgers
BEGIN
  UPDATE ledger_state SET revision = revision + 1 WHERE id = 1;
END;
--> statement-breakpoint
CREATE TRIGGER transactions_revision_insert
AFTER INSERT ON transactions
BEGIN
  UPDATE ledger_state SET revision = revision + 1 WHERE id = 1;
END;
--> statement-breakpoint
CREATE TRIGGER transactions_revision_update
AFTER UPDATE ON transactions
BEGIN
  UPDATE ledger_state SET revision = revision + 1 WHERE id = 1;
END;
--> statement-breakpoint
CREATE TRIGGER transactions_revision_delete
AFTER DELETE ON transactions
BEGIN
  UPDATE ledger_state SET revision = revision + 1 WHERE id = 1;
END;
--> statement-breakpoint
CREATE TRIGGER journal_lines_revision_insert
AFTER INSERT ON journal_lines
BEGIN
  UPDATE ledger_state SET revision = revision + 1 WHERE id = 1;
END;
--> statement-breakpoint
CREATE TRIGGER journal_lines_revision_update
AFTER UPDATE ON journal_lines
BEGIN
  UPDATE ledger_state SET revision = revision + 1 WHERE id = 1;
END;
--> statement-breakpoint
CREATE TRIGGER journal_lines_revision_delete
AFTER DELETE ON journal_lines
BEGIN
  UPDATE ledger_state SET revision = revision + 1 WHERE id = 1;
END;
