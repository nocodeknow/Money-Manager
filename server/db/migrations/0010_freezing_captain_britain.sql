PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_transaction_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`transaction_id` text NOT NULL,
	`action` text NOT NULL,
	`occurred_at` text NOT NULL,
	`before_json` text,
	`after_json` text,
	`ledger_names_json` text NOT NULL,
	`undo_of` integer,
	`epoch` integer NOT NULL,
	CONSTRAINT "history_action" CHECK("__new_transaction_history"."action" IN ('create', 'update', 'delete', 'undo')),
	CONSTRAINT "history_has_snapshot" CHECK("__new_transaction_history"."before_json" IS NOT NULL OR "__new_transaction_history"."after_json" IS NOT NULL),
	CONSTRAINT "history_epoch" CHECK("__new_transaction_history"."epoch" >= 0)
);
--> statement-breakpoint
INSERT INTO `__new_transaction_history`("id", "transaction_id", "action", "occurred_at", "before_json", "after_json", "ledger_names_json", "undo_of", "epoch") SELECT "id", "transaction_id", "action", "occurred_at", "before_json", "after_json", "ledger_names_json", "undo_of", "epoch" FROM `transaction_history`;--> statement-breakpoint
DROP TABLE `transaction_history`;--> statement-breakpoint
ALTER TABLE `__new_transaction_history` RENAME TO `transaction_history`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `history_transaction_idx` ON `transaction_history` (`transaction_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `history_undo_idx` ON `transaction_history` (`undo_of`);