CREATE TABLE `inbox_read_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "inbox_read_singleton" CHECK("inbox_read_state"."id"=1),
	CONSTRAINT "inbox_read_revision" CHECK("inbox_read_state"."revision">=0)
);
--> statement-breakpoint
DROP INDEX `agent_receipt_inbox_idx`;--> statement-breakpoint
ALTER TABLE `agent_inbox_receipts` ADD `event_key` text;--> statement-breakpoint
ALTER TABLE `agent_inbox_receipts` ADD `event_fingerprint` text;--> statement-breakpoint
ALTER TABLE `agent_inbox_receipts` ADD `bank_reference` text;--> statement-breakpoint
CREATE UNIQUE INDEX `agent_receipt_event_idx` ON `agent_inbox_receipts` (`event_key`);--> statement-breakpoint
CREATE INDEX `agent_receipt_inbox_idx` ON `agent_inbox_receipts` (`inbox_id`);--> statement-breakpoint
ALTER TABLE `inbox_entries` ADD `bank_reference` text;
--> statement-breakpoint
DROP TRIGGER agent_receipt_immutable;
--> statement-breakpoint
CREATE TRIGGER agent_receipt_immutable BEFORE UPDATE ON agent_inbox_receipts
WHEN NEW.source IS NOT OLD.source OR NEW.source_id IS NOT OLD.source_id
  OR NEW.fingerprint IS NOT OLD.fingerprint OR NEW.inbox_id IS NOT OLD.inbox_id
  OR NEW.owner IS NOT OLD.owner OR NEW.received_at IS NOT OLD.received_at
  OR NEW.event_key IS NOT OLD.event_key OR NEW.event_fingerprint IS NOT OLD.event_fingerprint
  OR NEW.bank_reference IS NOT OLD.bank_reference
BEGIN
  SELECT RAISE(ABORT, 'Agent source ID conflict');
END;
--> statement-breakpoint
CREATE TRIGGER agent_event_conflict BEFORE INSERT ON agent_inbox_receipts
WHEN NEW.event_key IS NOT NULL AND EXISTS (
  SELECT 1 FROM agent_inbox_receipts WHERE event_key=NEW.event_key
  AND event_fingerprint IS NOT NEW.event_fingerprint
)
BEGIN
  SELECT RAISE(ABORT, 'Agent bank reference conflict');
END;
--> statement-breakpoint
INSERT INTO inbox_read_state(id) VALUES (1);
--> statement-breakpoint
CREATE TRIGGER inbox_read_insert AFTER INSERT ON inbox_entries BEGIN
  UPDATE inbox_read_state SET revision=revision+1 WHERE id=1;
END;
--> statement-breakpoint
CREATE TRIGGER inbox_read_delete AFTER DELETE ON inbox_entries BEGIN
  UPDATE inbox_read_state SET revision=revision+1 WHERE id=1;
END;
--> statement-breakpoint
CREATE TRIGGER inbox_read_update AFTER UPDATE ON inbox_entries BEGIN
  UPDATE inbox_read_state SET revision=revision+1 WHERE id=1;
END;
