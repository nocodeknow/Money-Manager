CREATE TABLE `transaction_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`transaction_id` text NOT NULL,
	`action` text NOT NULL,
	`occurred_at` text NOT NULL,
	`before_json` text,
	`after_json` text,
	`ledger_names_json` text NOT NULL,
	`undo_of` integer,
	`epoch` integer NOT NULL,
	FOREIGN KEY (`undo_of`) REFERENCES `transaction_history`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "history_action" CHECK("transaction_history"."action" IN ('create', 'update', 'delete', 'undo')),
	CONSTRAINT "history_has_snapshot" CHECK("transaction_history"."before_json" IS NOT NULL OR "transaction_history"."after_json" IS NOT NULL),
	CONSTRAINT "history_epoch" CHECK("transaction_history"."epoch" >= 0)
);
--> statement-breakpoint
CREATE INDEX `history_transaction_idx` ON `transaction_history` (`transaction_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `history_undo_idx` ON `transaction_history` (`undo_of`);--> statement-breakpoint
CREATE TABLE `transaction_history_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`epoch` integer DEFAULT 0 NOT NULL,
	`started_at` text NOT NULL,
	CONSTRAINT "history_state_singleton" CHECK("transaction_history_state"."id" = 1)
);
--> statement-breakpoint
INSERT INTO transaction_history_state (id, epoch, started_at)
VALUES (1, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
CREATE TRIGGER history_no_update BEFORE UPDATE ON transaction_history
BEGIN
  SELECT RAISE(ABORT, 'Transaction history is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER history_no_delete BEFORE DELETE ON transaction_history
BEGIN
  SELECT RAISE(ABORT, 'Transaction history is append-only');
END;
