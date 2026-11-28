DROP INDEX `journal_transaction_ledger_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `journal_transaction_ledger_idx` ON `journal_lines` (`transaction_id`,`ledger_id`,(`debit_paise` > 0));