-- Opening corrections must never make recorded activity disappear from balances.
CREATE TRIGGER ledger_opening_date_history
BEFORE UPDATE OF opened_on ON ledgers
WHEN NEW.kind IN ('asset', 'person') AND EXISTS (
  SELECT 1 FROM journal_lines j JOIN transactions t ON t.id = j.transaction_id
  WHERE j.ledger_id = OLD.id AND t.posted = 1 AND t.date < NEW.opened_on
)
BEGIN
  SELECT RAISE(ABORT, 'Opening date cannot be after recorded transactions');
END;
--> statement-breakpoint
CREATE TRIGGER transaction_post_opening_dates
BEFORE UPDATE OF posted ON transactions WHEN OLD.posted = 0 AND NEW.posted = 1
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM journal_lines j JOIN ledgers l ON l.id = j.ledger_id
    WHERE j.transaction_id = NEW.id AND l.kind IN ('asset', 'person') AND NEW.date < l.opened_on
  ) THEN RAISE(ABORT, 'Transaction cannot precede a ledger opening date') END;
END;
--> statement-breakpoint
CREATE TRIGGER category_active_parent_insert
BEFORE INSERT ON ledgers
WHEN NEW.kind IN ('expense', 'income') AND NEW.archived = 0 AND NEW.parent_id IS NOT NULL
BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM ledgers WHERE id = NEW.parent_id AND archived = 1)
    THEN RAISE(ABORT, 'Restore the parent category first') END;
END;
--> statement-breakpoint
CREATE TRIGGER category_active_parent_update
BEFORE UPDATE OF parent_id, archived ON ledgers
WHEN NEW.kind IN ('expense', 'income') AND NEW.archived = 0 AND NEW.parent_id IS NOT NULL
BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM ledgers WHERE id = NEW.parent_id AND archived = 1)
    THEN RAISE(ABORT, 'Restore the parent category first') END;
END;
