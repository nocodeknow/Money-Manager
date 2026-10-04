CREATE TABLE `bootstrap` (
	`id` integer PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`applied_at` text NOT NULL,
	CONSTRAINT "bootstrap_singleton" CHECK("bootstrap"."id" = 1)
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
CREATE UNIQUE INDEX `journal_transaction_ledger_idx` ON `journal_lines` (`transaction_id`,`ledger_id`);--> statement-breakpoint
CREATE INDEX `journal_ledger_idx` ON `journal_lines` (`ledger_id`,`transaction_id`);--> statement-breakpoint
CREATE TABLE `ledgers` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`account_kind` text,
	`detail` text,
	`parent_id` text,
	`opening_balance_paise` integer DEFAULT 0 NOT NULL,
	`opened_on` text,
	`archived` integer DEFAULT false NOT NULL,
	`sort_order` integer NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `ledgers`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ledger_kind" CHECK("ledgers"."kind" IN ('asset', 'person', 'expense', 'income')),
	CONSTRAINT "ledger_id" CHECK(length("ledgers"."id") BETWEEN 5 AND 120 AND (
        ("ledgers"."kind" = 'asset' AND substr("ledgers"."id", 1, 4) = 'acc_') OR
        ("ledgers"."kind" = 'person' AND substr("ledgers"."id", 1, 4) = 'per_') OR
        ("ledgers"."kind" = 'expense' AND substr("ledgers"."id", 1, 4) = 'exp_') OR
        ("ledgers"."kind" = 'income' AND substr("ledgers"."id", 1, 4) = 'inc_'))),
	CONSTRAINT "ledger_name" CHECK(length(trim("ledgers"."name")) BETWEEN 1 AND 120),
	CONSTRAINT "ledger_detail" CHECK("ledgers"."detail" IS NULL OR length("ledgers"."detail") <= 1000),
	CONSTRAINT "ledger_order" CHECK(typeof("ledgers"."sort_order") = 'integer' AND "ledgers"."sort_order" >= 0),
	CONSTRAINT "ledger_archived" CHECK("ledgers"."archived" IN (0, 1)),
	CONSTRAINT "opening_money" CHECK(typeof("ledgers"."opening_balance_paise") = 'integer'
        AND "ledgers"."opening_balance_paise" BETWEEN -9000000000000 AND 9000000000000),
	CONSTRAINT "ledger_shape" CHECK(("ledgers"."kind" = 'asset' AND "ledgers"."account_kind" IS NOT NULL
          AND "ledgers"."account_kind" IN ('bank','cash','wallet','giftcard','other') AND "ledgers"."parent_id" IS NULL) OR
        ("ledgers"."kind" = 'person' AND "ledgers"."account_kind" IS NULL AND "ledgers"."parent_id" IS NULL) OR
        ("ledgers"."kind" IN ('expense','income') AND "ledgers"."account_kind" IS NULL
          AND "ledgers"."opening_balance_paise" = 0 AND "ledgers"."opened_on" IS NULL)),
	CONSTRAINT "opening_date" CHECK("ledgers"."kind" IN ('expense','income') OR ("ledgers"."opened_on" IS NOT NULL
        AND "ledgers"."opened_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
        AND "ledgers"."opened_on" >= '0001-01-01' AND date("ledgers"."opened_on", '+0 days') IS "ledgers"."opened_on"))
);
--> statement-breakpoint
CREATE INDEX `ledgers_kind_order_idx` ON `ledgers` (`kind`,`sort_order`);--> statement-breakpoint
CREATE INDEX `ledgers_parent_idx` ON `ledgers` (`parent_id`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`type` text NOT NULL,
	`description` text NOT NULL,
	`note` text,
	`source` text NOT NULL,
	`account_id` text NOT NULL,
	`to_account_id` text,
	`posted` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `ledgers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`to_account_id`) REFERENCES `ledgers`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "transaction_id" CHECK(length("transactions"."id") BETWEEN 1 AND 120),
	CONSTRAINT "transaction_type" CHECK("transactions"."type" IN ('expense','income','transfer','split')),
	CONSTRAINT "transaction_source" CHECK("transactions"."source" IN ('manual','import')),
	CONSTRAINT "transaction_description" CHECK(length(trim("transactions"."description")) BETWEEN 1 AND 500),
	CONSTRAINT "transaction_note" CHECK("transactions"."note" IS NULL OR length("transactions"."note") <= 4000),
	CONSTRAINT "transaction_posted" CHECK("transactions"."posted" IN (0, 1)),
	CONSTRAINT "transaction_date" CHECK("transactions"."date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
        AND "transactions"."date" >= '0001-01-01' AND date("transactions"."date", '+0 days') IS "transactions"."date")
);
--> statement-breakpoint
CREATE INDEX `transactions_date_idx` ON `transactions` (`posted`,`date`,`id`);--> statement-breakpoint
CREATE INDEX `transactions_type_date_idx` ON `transactions` (`posted`,`type`,`date`);