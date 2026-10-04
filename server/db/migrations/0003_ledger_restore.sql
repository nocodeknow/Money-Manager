CREATE TABLE `ledger_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`last_restore_id` text,
	`last_restore_hash` text,
	`last_restore_revision` integer,
	CONSTRAINT "ledger_state_singleton" CHECK("ledger_state"."id" = 1),
	CONSTRAINT "ledger_revision" CHECK(typeof("ledger_state"."revision") = 'integer' AND "ledger_state"."revision" BETWEEN 0 AND 9007199254740991)
);
