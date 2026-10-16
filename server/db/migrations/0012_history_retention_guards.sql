-- Restore guards dropped by the 0010 table rebuild in a separate forward migration.
-- Keep 0010 byte-for-byte identical to the version already recorded by installed databases.
CREATE TRIGGER history_no_update BEFORE UPDATE ON transaction_history
BEGIN
  SELECT RAISE(ABORT, 'Transaction history cannot be edited');
END;
--> statement-breakpoint
-- Match the fixed policy in shared/history.ts. Only expired or excess rows may be deleted.
CREATE TRIGGER history_no_delete BEFORE DELETE ON transaction_history
WHEN OLD.occurred_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')
  AND OLD.id IN (SELECT id FROM transaction_history ORDER BY id DESC LIMIT 1000)
BEGIN
  SELECT RAISE(ABORT, 'Retained transaction history cannot be deleted');
END;
