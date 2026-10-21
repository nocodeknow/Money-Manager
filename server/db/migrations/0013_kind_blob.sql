CREATE TABLE `import_preferences` (
	`id` integer PRIMARY KEY NOT NULL,
	`enabled_methods` text DEFAULT '["local-json"]' NOT NULL,
	CONSTRAINT "import_preferences_singleton" CHECK("import_preferences"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `inbox_local_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`hash` text NOT NULL,
	`owner` text NOT NULL
);

--> statement-breakpoint
INSERT INTO import_preferences (id) VALUES (1);
--> statement-breakpoint
CREATE TRIGGER inbox_local_receipt_immutable BEFORE UPDATE OF hash ON inbox_local_receipts
WHEN NEW.hash != OLD.hash BEGIN
  SELECT RAISE(ABORT, 'Local import ID already used with different contents');
END;
