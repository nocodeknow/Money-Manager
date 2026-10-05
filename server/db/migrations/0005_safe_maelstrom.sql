CREATE TABLE `inbox_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`amount_paise` integer NOT NULL,
	`account_id` text NOT NULL,
	`direction` text NOT NULL,
	`narration_hint` text NOT NULL,
	`received_at` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `ledgers`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "inbox_money" CHECK(typeof("inbox_entries"."amount_paise") = 'integer' AND "inbox_entries"."amount_paise" > 0 AND "inbox_entries"."amount_paise" <= 9000000000000),
	CONSTRAINT "inbox_direction" CHECK("inbox_entries"."direction" IN ('debit', 'credit')),
	CONSTRAINT "inbox_hint" CHECK(length("inbox_entries"."narration_hint") <= 500),
	CONSTRAINT "inbox_date" CHECK("inbox_entries"."date" >= '0001-01-01' AND "inbox_entries"."date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date("inbox_entries"."date", '+0 days') IS "inbox_entries"."date")
);
--> statement-breakpoint
CREATE INDEX `inbox_date_idx` ON `inbox_entries` (`date`,`received_at`);