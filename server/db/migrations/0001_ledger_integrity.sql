-- Financial invariants that cannot be expressed as per-row CHECK constraints.
CREATE TRIGGER ledger_identity_immutable
BEFORE UPDATE OF id, kind ON ledgers
WHEN NEW.id <> OLD.id OR NEW.kind <> OLD.kind
BEGIN
  SELECT RAISE(ABORT, 'Ledger identity and kind cannot change');
END;
--> statement-breakpoint
CREATE TRIGGER category_parent_insert
BEFORE INSERT ON ledgers WHEN NEW.parent_id IS NOT NULL
BEGIN
  SELECT CASE WHEN NEW.parent_id = NEW.id OR NOT EXISTS (
    SELECT 1 FROM ledgers WHERE id = NEW.parent_id AND kind = NEW.kind
  ) THEN RAISE(ABORT, 'Category parent must exist and have the same kind') END;
END;
--> statement-breakpoint
CREATE TRIGGER category_parent_update
BEFORE UPDATE OF parent_id ON ledgers WHEN NEW.parent_id IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM ledgers WHERE id = NEW.parent_id AND kind = NEW.kind
  ) THEN RAISE(ABORT, 'Category parent must exist and have the same kind') END;
  SELECT CASE WHEN EXISTS (
    WITH RECURSIVE ancestors(id, parent_id) AS (
      SELECT id, parent_id FROM ledgers WHERE id = NEW.parent_id
      UNION
      SELECT l.id, l.parent_id FROM ledgers l JOIN ancestors a ON l.id = a.parent_id
    ) SELECT 1 FROM ancestors WHERE id = NEW.id
  ) THEN RAISE(ABORT, 'Category hierarchy cannot contain a cycle') END;
END;
--> statement-breakpoint
CREATE TRIGGER transaction_insert_unposted
BEFORE INSERT ON transactions WHEN NEW.posted <> 0
BEGIN
  SELECT RAISE(ABORT, 'Insert transaction and lines before posting');
END;
--> statement-breakpoint
CREATE TRIGGER transaction_update_unposted
BEFORE UPDATE ON transactions WHEN OLD.posted = 1 AND NEW.posted = 1
BEGIN
  SELECT RAISE(ABORT, 'Edit transactions in an atomic unpost/change/repost batch');
END;
--> statement-breakpoint
CREATE TRIGGER journal_insert_unposted
BEFORE INSERT ON journal_lines
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM transactions WHERE id = NEW.transaction_id AND posted = 1
  ) THEN RAISE(ABORT, 'Posted journal lines cannot change directly') END;
END;
--> statement-breakpoint
CREATE TRIGGER journal_update_unposted
BEFORE UPDATE ON journal_lines
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM transactions WHERE id IN (OLD.transaction_id, NEW.transaction_id) AND posted = 1
  ) THEN RAISE(ABORT, 'Posted journal lines cannot change directly') END;
END;
--> statement-breakpoint
CREATE TRIGGER journal_delete_unposted
BEFORE DELETE ON journal_lines
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM transactions WHERE id = OLD.transaction_id AND posted = 1
  ) THEN RAISE(ABORT, 'Posted journal lines cannot change directly') END;
END;
--> statement-breakpoint
CREATE TRIGGER transaction_post_balanced
BEFORE UPDATE OF posted ON transactions WHEN NEW.posted = 1 AND OLD.posted = 0
BEGIN
  SELECT CASE WHEN (
    SELECT count(*) FROM journal_lines WHERE transaction_id = NEW.id
  ) NOT BETWEEN 2 AND 100 THEN RAISE(ABORT, 'Journal entry needs 2 to 100 allocations') END;
  SELECT CASE WHEN (
    SELECT sum(debit_paise) - sum(credit_paise) FROM journal_lines WHERE transaction_id = NEW.id
  ) <> 0 THEN RAISE(ABORT, 'Journal entry must balance exactly') END;
  SELECT CASE WHEN (
    SELECT max(position) + 1 - count(*) FROM journal_lines WHERE transaction_id = NEW.id
  ) <> 0 THEN RAISE(ABORT, 'Journal allocation positions must be contiguous') END;
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM journal_lines j JOIN ledgers l ON l.id = j.ledger_id
    WHERE j.transaction_id = NEW.id
      AND ((l.kind = 'expense' AND j.credit_paise > 0) OR (l.kind = 'income' AND j.debit_paise > 0))
  ) THEN RAISE(ABORT, 'Category allocations have the wrong direction') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM journal_lines WHERE transaction_id = NEW.id AND ledger_id = NEW.account_id
  ) OR (NEW.to_account_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM journal_lines WHERE transaction_id = NEW.id AND ledger_id = NEW.to_account_id
  )) THEN RAISE(ABORT, 'Display accounts must belong to the journal entry') END;
  SELECT CASE WHEN NEW.type = 'split' AND (
    SELECT count(*) FROM journal_lines WHERE transaction_id = NEW.id
  ) < 3 THEN RAISE(ABORT, 'Split entry needs at least three allocations') END;
  SELECT CASE WHEN NEW.type <> 'split' AND (
    SELECT count(*) FROM journal_lines WHERE transaction_id = NEW.id
  ) <> 2 THEN RAISE(ABORT, 'Simple entry needs exactly two allocations') END;
  SELECT CASE WHEN NEW.type IN ('expense', 'income') AND (
    NEW.to_account_id IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM journal_lines j JOIN ledgers l ON l.id = j.ledger_id
      WHERE j.transaction_id = NEW.id AND l.kind = NEW.type
    ) OR NOT EXISTS (
      SELECT 1 FROM journal_lines j JOIN ledgers l ON l.id = j.ledger_id
      WHERE j.transaction_id = NEW.id AND j.ledger_id = NEW.account_id AND l.kind IN ('asset', 'person')
        AND ((NEW.type = 'expense' AND j.credit_paise > 0) OR (NEW.type = 'income' AND j.debit_paise > 0))
    )
  ) THEN RAISE(ABORT, 'Income/expense entry has invalid accounts') END;
  SELECT CASE WHEN NEW.type = 'transfer' AND (
    NEW.to_account_id IS NULL OR EXISTS (
      SELECT 1 FROM journal_lines j JOIN ledgers l ON l.id = j.ledger_id
      WHERE j.transaction_id = NEW.id AND l.kind NOT IN ('asset', 'person')
    ) OR NOT EXISTS (
      SELECT 1 FROM journal_lines WHERE transaction_id = NEW.id AND ledger_id = NEW.account_id AND credit_paise > 0
    ) OR NOT EXISTS (
      SELECT 1 FROM journal_lines WHERE transaction_id = NEW.id AND ledger_id = NEW.to_account_id AND debit_paise > 0
    )
  ) THEN RAISE(ABORT, 'Transfer entry has invalid accounts') END;
END;
