ALTER TABLE `transactions` ADD `modified_at` text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX `history_time_idx` ON `transaction_history` (`occurred_at`,`id`);
--> statement-breakpoint
-- Backfill metadata without unposting financial entries, fabricating history, or changing revision.
DROP TRIGGER transaction_update_unposted;
--> statement-breakpoint
DROP TRIGGER transactions_revision_update;
--> statement-breakpoint
UPDATE transactions SET modified_at = strftime('%Y-%m-%dT%H:%M:%fZ', date || 'T00:00:00+05:30');
--> statement-breakpoint
CREATE TRIGGER transaction_update_unposted
BEFORE UPDATE ON transactions WHEN OLD.posted = 1 AND NEW.posted = 1
BEGIN
  SELECT RAISE(ABORT, 'Edit transactions in an atomic unpost/change/repost batch');
END;
--> statement-breakpoint
CREATE TRIGGER transactions_revision_update
AFTER UPDATE ON transactions
BEGIN
  UPDATE ledger_state SET revision = revision + 1 WHERE id = 1;
END;
--> statement-breakpoint
-- Covers raw inserts too; app writes provide their own timestamp or historical date fallback.
CREATE TRIGGER transaction_modified_at_default
AFTER INSERT ON transactions WHEN NEW.modified_at = ''
BEGIN
  UPDATE transactions SET modified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;
