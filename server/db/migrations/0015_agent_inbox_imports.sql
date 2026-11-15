CREATE TABLE `agent_import_credentials` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`owner_email` text NOT NULL,
	`created_at` text NOT NULL,
	`last_used_at` text,
	`revoked_at` text,
	`rate_window` integer DEFAULT 0 NOT NULL,
	`rate_count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `agent_import_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`last_checked_at` text,
	`last_import_at` text,
	`last_error` text,
	CONSTRAINT "agent_import_state_singleton" CHECK("agent_import_state"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `agent_inbox_receipts` (
	`source` text NOT NULL,
	`source_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`inbox_id` text NOT NULL,
	`owner` text NOT NULL,
	`received_at` text NOT NULL,
	PRIMARY KEY(`source`, `source_id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_receipt_inbox_idx` ON `agent_inbox_receipts` (`inbox_id`);
--> statement-breakpoint
INSERT INTO agent_import_state (id) VALUES (1);
--> statement-breakpoint
CREATE TRIGGER agent_receipt_immutable BEFORE UPDATE ON agent_inbox_receipts
WHEN NEW.source != OLD.source OR NEW.source_id != OLD.source_id OR NEW.fingerprint != OLD.fingerprint
  OR NEW.inbox_id != OLD.inbox_id OR NEW.owner != OLD.owner OR NEW.received_at != OLD.received_at
BEGIN
  SELECT RAISE(ABORT, 'Agent source ID conflict');
END;
