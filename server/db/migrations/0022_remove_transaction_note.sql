-- Remove the unused transactions.note column while preserving all rows, indexes, and triggers.
-- Guard: abort if any transaction still has non-empty note data.
CREATE TABLE __note_removal_guard (ok INTEGER NOT NULL CHECK (ok = 1));
--> statement-breakpoint
INSERT INTO __note_removal_guard SELECT CASE WHEN EXISTS (
  SELECT 1 FROM transactions WHERE note IS NOT NULL AND trim(note) <> ''
) THEN 0 ELSE 1 END;
--> statement-breakpoint
DROP TABLE __note_removal_guard;
--> statement-breakpoint
CREATE TABLE __preserved_transactions AS SELECT * FROM transactions;
--> statement-breakpoint
CREATE TABLE __preserved_journal_lines AS SELECT * FROM journal_lines;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "journal_delete_unposted";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "journal_insert_unposted";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "journal_lines_revision_delete";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "journal_lines_revision_insert";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "journal_lines_revision_update";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "journal_update_unposted";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "ledger_opening_date_history";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "transaction_insert_unposted";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "transaction_modified_at_default";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "transaction_post_balanced";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "transaction_post_leaf_categories";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "transaction_post_opening_dates";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "transaction_update_unposted";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "transactions_revision_delete";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "transactions_revision_insert";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "transactions_revision_update";
--> statement-breakpoint
DROP TABLE journal_lines;
--> statement-breakpoint
DROP TABLE transactions;
--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`type` text NOT NULL,
	`description` text NOT NULL,
	`source` text NOT NULL,
	`account_id` text NOT NULL,
	`to_account_id` text,
	`posted` integer DEFAULT false NOT NULL,
	`modified_at` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `ledgers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`to_account_id`) REFERENCES `ledgers`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "transaction_id" CHECK(length("transactions"."id") BETWEEN 1 AND 120),
	CONSTRAINT "transaction_type" CHECK("transactions"."type" IN ('expense','income','transfer','split')),
	CONSTRAINT "transaction_source" CHECK("transactions"."source" IN ('manual','import')),
	CONSTRAINT "transaction_description" CHECK(length("transactions"."description") <= 500),
	CONSTRAINT "transaction_posted" CHECK("transactions"."posted" IN (0, 1)),
	CONSTRAINT "transaction_date" CHECK("transactions"."date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
        AND "transactions"."date" >= '0001-01-01' AND date("transactions"."date", '+0 days') IS "transactions"."date")
);
--> statement-breakpoint
CREATE TABLE `journal_lines` (
	`transaction_id` text NOT NULL,
	`position` integer NOT NULL,
	`ledger_id` text NOT NULL,
	`debit_paise` integer NOT NULL,
	`credit_paise` integer NOT NULL,
	PRIMARY KEY(`transaction_id`, `position`),
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ledger_id`) REFERENCES `ledgers`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "line_position" CHECK(typeof("journal_lines"."position") = 'integer' AND "journal_lines"."position" BETWEEN 0 AND 99),
	CONSTRAINT "line_money" CHECK(typeof("journal_lines"."debit_paise") = 'integer' AND typeof("journal_lines"."credit_paise") = 'integer'
        AND "journal_lines"."debit_paise" BETWEEN 0 AND 9000000000000
        AND "journal_lines"."credit_paise" BETWEEN 0 AND 9000000000000
        AND (("journal_lines"."debit_paise" > 0 AND "journal_lines"."credit_paise" = 0)
          OR ("journal_lines"."credit_paise" > 0 AND "journal_lines"."debit_paise" = 0)))
);
--> statement-breakpoint
INSERT INTO transactions (id, date, type, description, source, account_id, to_account_id, posted, modified_at)
SELECT id, date, type, description, source, account_id, to_account_id, posted, modified_at FROM __preserved_transactions;
--> statement-breakpoint
INSERT INTO journal_lines SELECT * FROM __preserved_journal_lines;
--> statement-breakpoint
CREATE INDEX `journal_ledger_idx` ON `journal_lines` (`ledger_id`,`transaction_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `journal_transaction_ledger_idx` ON `journal_lines` (`transaction_id`,`ledger_id`,(`debit_paise` > 0));
--> statement-breakpoint
CREATE INDEX `transactions_date_idx` ON `transactions` (`posted`,`date`,`id`);
--> statement-breakpoint
CREATE INDEX `transactions_type_date_idx` ON `transactions` (`posted`,`type`,`date`);
--> statement-breakpoint
CREATE TRIGGER journal_delete_unposted
BEFORE DELETE ON journal_lines
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM transactions WHERE id = OLD.transaction_id AND posted = 1
  ) THEN RAISE(ABORT, 'Posted journal lines cannot change directly') END;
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
CREATE TRIGGER journal_lines_revision_delete
AFTER DELETE ON journal_lines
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
CREATE TRIGGER journal_update_unposted
BEFORE UPDATE ON journal_lines
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM transactions WHERE id IN (OLD.transaction_id, NEW.transaction_id) AND posted = 1
  ) THEN RAISE(ABORT, 'Posted journal lines cannot change directly') END;
END;
--> statement-breakpoint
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
CREATE TRIGGER transaction_insert_unposted
BEFORE INSERT ON transactions WHEN NEW.posted <> 0
BEGIN
  SELECT RAISE(ABORT, 'Insert transaction and lines before posting');
END;
--> statement-breakpoint
CREATE TRIGGER transaction_modified_at_default
AFTER INSERT ON transactions WHEN NEW.modified_at = ''
BEGIN
  UPDATE transactions SET modified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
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
    SELECT sum(credit_paise) FROM journal_lines WHERE transaction_id = NEW.id
  ) > 9000000000000 THEN RAISE(ABORT, 'Journal entry exceeds supported amount range') END;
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
    NEW.to_account_id IS NULL OR NEW.account_id = NEW.to_account_id OR EXISTS (
      SELECT 1 FROM journal_lines j JOIN ledgers l ON l.id = j.ledger_id
      WHERE j.transaction_id = NEW.id AND l.kind NOT IN ('asset', 'person')
    ) OR NOT EXISTS (
      SELECT 1 FROM journal_lines WHERE transaction_id = NEW.id AND ledger_id = NEW.account_id AND credit_paise > 0
    ) OR NOT EXISTS (
      SELECT 1 FROM journal_lines WHERE transaction_id = NEW.id AND ledger_id = NEW.to_account_id AND debit_paise > 0
    )
  ) THEN RAISE(ABORT, 'Transfer entry has invalid accounts') END;
END;
--> statement-breakpoint
CREATE TRIGGER transaction_post_leaf_categories
BEFORE UPDATE OF posted ON transactions WHEN NEW.posted = 1 AND OLD.posted = 0
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM journal_lines j JOIN ledgers category ON category.id = j.ledger_id
    WHERE j.transaction_id = NEW.id AND category.kind IN ('expense', 'income')
      AND EXISTS (SELECT 1 FROM ledgers child WHERE child.parent_id = category.id)
  ) THEN RAISE(ABORT, 'Only leaf categories accept transaction entries') END;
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
CREATE TRIGGER transaction_update_unposted
BEFORE UPDATE ON transactions WHEN OLD.posted = 1 AND NEW.posted = 1
BEGIN
  SELECT RAISE(ABORT, 'Edit transactions in an atomic unpost/change/repost batch');
END;
--> statement-breakpoint
CREATE TRIGGER transactions_revision_delete
AFTER DELETE ON transactions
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
DROP TABLE __preserved_journal_lines;
--> statement-breakpoint
DROP TABLE __preserved_transactions;
