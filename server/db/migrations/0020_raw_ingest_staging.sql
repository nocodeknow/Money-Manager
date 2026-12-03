CREATE TABLE `gmail_watch_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`email_address` text,
	`history_id` text,
	`expiration` text,
	`last_synced_at` text,
	`last_renewed_at` text,
	`last_error` text,
	CONSTRAINT "gmail_watch_singleton" CHECK("gmail_watch_state"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `raw_ingest_events` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`external_id` text NOT NULL,
	`received_at` text NOT NULL,
	`occurred_at` text,
	`sender` text,
	`subject` text,
	`body_text` text NOT NULL,
	`metadata_json` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`processed_at` text,
	`inbox_ids_json` text,
	CONSTRAINT "raw_ingest_status" CHECK("raw_ingest_events"."status" IN ('pending', 'processed', 'ignored'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `raw_ingest_source_ext_idx` ON `raw_ingest_events` (`source`,`external_id`);
--> statement-breakpoint
CREATE INDEX `raw_ingest_status_time_idx` ON `raw_ingest_events` (`status`,`received_at`,`id`);
